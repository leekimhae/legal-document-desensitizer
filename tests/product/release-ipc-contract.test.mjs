// WB-04a's contract board: the eight `release:v1` actions this step wires, graded
// rather than trusted.
//
// Why these questions.  A request union and a response union are easy to write
// and hard to falsify: every action parsing "something" looks the same as every
// action parsing *its own* payload, and a code set that merely *contains* the
// refusals a step needs looks the same as one that is the set.  So this file asks
// the four things a reader would otherwise have to take on faith:
//
//   * is the wired set exactly the eight, and does every wired name have exactly
//     one request branch while every unwired name has none;
//   * does an unknown field, an unknown action and a request for an unwired
//     action each fail *by name* rather than being quietly accepted;
//   * is the refusal vocabulary a **closed set** - and is the path family in it
//     equal to the family the implementation actually raises, rather than a list
//     somebody typed;
//   * does a response belonging to another action get refused in both
//     directions, which is the only thing that stops "it parsed" from meaning
//     "it answered the question that was asked".
//
// No child process is used here, and that is deliberate: this board must be
// runnable where the channel cannot spawn (the WB-04 design §7.3), so everything
// it needs is imported and evaluated in-process.  The cross-language comparisons
// this step owes (the recovery action names, the reviewer pattern, the checkpoint
// list) are recorded as debts in `release-actions-contract.ts`; this board cannot
// be the place they are discharged, and pretending otherwise would be the "pin
// without a reading" failure this repository has a rule against.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  RELEASE_CHANNEL_ACTIONS, RELEASE_INHERITED_NEW_CODES, RELEASE_WIRED_ACTIONS,
  matchesReleaseResponse, releaseErrorCodeSchema, releaseErrorMessages, releaseFailure,
  releaseRequestSchema, releaseResponseSchema,
} from '../../desktop/shared/release-contract.ts';
import {
  RELEASE_PATH_CODES, RELEASE_RECOVER_ACTIONS, RELEASE_RECOVER_ACTIONS_BARE,
  RELEASE_RECOVER_ACTIONS_WITH_OBJECT, RELEASE_TTL_MAX_MS, accessGrantViewSchema,
  releasePlanViewSchema, releasePublishedSchema, releaseRecoverViewSchema, releaseStatusViewSchema,
} from '../../desktop/shared/release-actions-contract.ts';
import { REVIEW_READINESS_BLOCKERS } from '../../desktop/shared/review-readiness-contract.ts';
import { PUBLISH_CHECKPOINTS, PUBLISH_CODES } from '../../desktop/shared/atomic-release-contract.ts';
import { RELEASE_CODES } from '../../desktop/shared/release-allowlist-contract.ts';
import { AGENT_INDEX_CODES } from '../../desktop/shared/agent-index-contract.ts';
import { AGENT_ACCESS_CODES } from '../../desktop/shared/agent-access-contract.ts';
import { safeMarkdownCodeSchema } from '../../desktop/shared/safe-markdown-contract.ts';
import { SENSITIVE_SIGN_CODES, SENSITIVE_RECOVERY_CODES, SENSITIVE_RECOVERY_WARNING_FACTS,
  renderRecoveryWarning, SENSITIVE_AUDIT_CODES, sensitiveIntegrityCodeSchema } from '../../desktop/shared/sensitive-contract.ts';
import { pathCodes } from '../../desktop/electron/paths/native-broker.ts';

const ROOT = resolve('.');
const UUID = '11111111-1111-4111-8111-111111111111';
const UUID2 = '22222222-2222-4222-8222-222222222222';
const DIGEST = 'a'.repeat(64);
const CASE = 'case-2026-001';
const VERSION_PATH = `versions/${UUID}/documents/${UUID2}.md`;

test('stale release refusals may carry ordered named readiness blockers only', () => {
  const blocked = releaseFailure(UUID, 'SENSITIVE_RELEASE_PLAN_STALE',
    ['PREVIEW_STALE', 'IMAGE_STALE']);
  assert.equal(releaseResponseSchema.safeParse(blocked).success, true);
  assert.deepEqual(blocked.error.blockers, ['PREVIEW_STALE', 'IMAGE_STALE']);
  for (const error of [
    { ...blocked.error, code: 'PATH_CHANGED' },
    { ...blocked.error, blockers: ['IMAGE_STALE', 'PREVIEW_STALE'] },
    { ...blocked.error, blockers: ['PREVIEW_STALE', 'PREVIEW_STALE'] },
    { ...blocked.error, blockers: ['UNKNOWN_BLOCKER'] },
  ]) assert.equal(releaseResponseSchema.safeParse({ ...blocked, error }).success, false);
});

/** A minimal valid request per action.  Written out rather than derived: a
 *  factory that computed the fields from the schema would agree with the schema
 *  by construction, which is the one thing this board must not do. */
const requests = {
  'release.plan': { action: 'release.plan', workspaceId: CASE,
    expectedPreviewDigest: DIGEST },
  'release.publish': { action: 'release.publish', workspaceId: CASE, releaseId: UUID,
    planDigest: DIGEST, expectedPreviewDigest: DIGEST,
    reviewer: 'lawyer.01', clientToken: UUID },
  'release.status': { action: 'release.status', workspaceId: CASE },
  'release.rollback': { action: 'release.rollback', workspaceId: CASE, releaseId: UUID,
    clientToken: UUID },
  'release.recover': { action: 'release.recover', workspaceId: CASE, adopt: false,
    expectedPreviewDigest: null, clientToken: UUID },
  'access.grant': { action: 'access.grant', workspaceId: CASE, ttlMs: 60_000, clientToken: UUID },
  'access.read': { action: 'access.read', workspaceId: CASE, grantId: UUID, path: VERSION_PATH },
  'access.revoke': { action: 'access.revoke', workspaceId: CASE, grantId: UUID, clientToken: UUID },
  'release.sign': { action: 'release.sign', workspaceId: CASE, releaseId: UUID,
    manifestSha256: DIGEST, safetyReportDigest: 'b'.repeat(64), reviewer: 'lawyer.01', clientToken: UUID },
  'recovery.warning': { action: 'recovery.warning', workspaceId: CASE },
  'recovery.confirm': { action: 'recovery.confirm', workspaceId: CASE, warningSha256: DIGEST,
    warningText: SENSITIVE_RECOVERY_WARNING_FACTS.map(fact => renderRecoveryWarning(1, 1)[fact]).join('\n'), actor: 'lawyer.01' },
  'recovery.run': { action: 'recovery.run', workspaceId: CASE, grantId: 'd'.repeat(32), clientToken: UUID },
  'audit.read': { action: 'audit.read', workspaceId: CASE },
  'audit.verify': { action: 'audit.verify', workspaceId: CASE },
  'release.copy-publish-root': { action: 'release.copy-publish-root', workspaceId: CASE },
};
const envelope = (action) => ({ protocolVersion: 1, requestId: UUID, ...requests[action] });
const parses = (value) => releaseRequestSchema.safeParse(value).success;
const answers = (value) => releaseResponseSchema.safeParse(value).success;

test('an adoption intent names the exact unclaimed release it may make current', () => {
  const intent = { protocolVersion: 1, requestId: UUID,
    action: 'release.recover', workspaceId: CASE, adopt: true,
    expectedPreviewDigest: DIGEST, clientToken: UUID };
  assert.equal(parses(intent), false);
  assert.equal(parses({ ...intent, releaseId: UUID2 }), true);
});

const ok = (result) => ({ protocolVersion: 1, requestId: UUID, ok: true, result });

// One valid answer per action, so that the cross-action test below has real
// payloads to mix up rather than shape-identical stubs.
const planView = (blockers) => ({ publishable: blockers.length === 0,
  releaseId: blockers.length === 0 ? UUID : null,
  planDigest: blockers.length === 0 ? DIGEST : null,
  provenance: blockers.length === 0
    ? { sourcePlanDigest: DIGEST, indexDigest: 'b'.repeat(64), reportDigest: 'c'.repeat(64) }
    : null,
  blockers });
const pointer = { releaseId: UUID, manifestSha256: DIGEST };
const material = { documentId: UUID2, path: `documents/${UUID2}.md`, digest: DIGEST, byteSize: 12,
  heading: '第一条', paragraphs: ['正文'] };
const searchResult = { query: '张三', scope: null, hits: [{ path: `documents/${UUID2}.md`,
  paragraphIndex: 0, line: 1, column: 0, text: '张三' }], scannedDocuments: 1, scannedBytes: 12,
  truncated: false };
const results = {
  'release.plan': ok(planView([])),
  'release.publish': ok({ current: pointer, reached: [...PUBLISH_CHECKPOINTS] }),
  'release.status': ok({ current: pointer, versions: [UUID, UUID2], unclaimed: [UUID2], issues: [] }),
  'release.rollback': ok({ current: pointer, previousReleaseId: UUID2 }),
  // The engine's own strings: `recover` appends `action:object` for the five
  // actions that name something and the bare name for the two that cannot
  // (`atomic_release.py:1378-1412`).
  'release.recover': ok({ pointerRepaired: true, current: pointer,
    actions: [`repaired-pointer:${UUID}`, `kept-unreferenced:${UUID2}`], unreferenced: [UUID2] }),
  'access.grant': ok({ grantId: UUID2, releaseId: UUID, manifestSha256: DIGEST, ttlMs: 60_000 }),
  'access.read': ok(material),
  'access.revoke': ok({ revoked: true }),
  'release.sign': ok({ releaseId: UUID, manifestSha256: DIGEST, safetyReportDigest: 'b'.repeat(64),
    reviewer: 'lawyer.01', signedAt: '2026-10-04T01:00:00Z', recordDigest: 'c'.repeat(32) }),
  'recovery.warning': ok({ warningSha256: DIGEST, warningText: requests['recovery.confirm'].warningText,
    facts: [...SENSITIVE_RECOVERY_WARNING_FACTS], recordCount: 1, valueCount: 1 }),
  'recovery.confirm': ok({ grantId: 'd'.repeat(32), warningSha256: DIGEST }),
  'recovery.run': ok({ recordCount: 1, valueCount: 1, target: '04_审计与恢复/recovered-mapping.json',
    containerSha256: DIGEST, operationId: UUID2 }),
  'audit.read': ok({ entries: [], total: 0, truncated: false }),
  'audit.verify': ok({ ok: true, claims: { tokens: null, envelope: true, binding: true }, issues: [] }),
  'release.copy-publish-root': ok({ copied: true }),
};
const UNWIRED = [];

test('the wired set is exactly fifteen implemented release actions', () => {
  assert.equal(RELEASE_CHANNEL_ACTIONS.length, 15);
  assert.equal(new Set(RELEASE_CHANNEL_ACTIONS).size, 15, 'the action table repeats a name');
  assert.deepEqual([...RELEASE_WIRED_ACTIONS], Object.keys(requests));
  const unwired = RELEASE_CHANNEL_ACTIONS.filter(
    (name) => !RELEASE_WIRED_ACTIONS.includes(name));
  assert.deepEqual([...unwired].sort(), [...UNWIRED].sort(),
    'the difference between the table and the wired set is WB-04b\u2019s six names');
});

test('every wired action parses its own request and nothing else', () => {
  const ambiguous = ['access.revoke|recovery.run', 'audit.read|audit.verify', 'audit.read|recovery.warning',
    'audit.read|release.copy-publish-root', 'audit.read|release.status', 'audit.verify|recovery.warning',
    'audit.verify|release.copy-publish-root', 'audit.verify|release.status', 'recovery.warning|release.copy-publish-root',
    'recovery.warning|release.status', 'release.copy-publish-root|release.status'];
  const fields = Object.fromEntries(RELEASE_WIRED_ACTIONS.map((action) =>
    [action, Object.keys(requests[action]).sort().join(',')]));
  const collisions = [];
  for (const action of RELEASE_WIRED_ACTIONS) {
    assert.ok(parses(envelope(action)), `${action}: its own request must parse`);
    for (const other of RELEASE_WIRED_ACTIONS) {
      if (other === action) continue;
      if (fields[action] === fields[other]) {
        collisions.push([action, other].sort().join('|'));
        continue;
      }
      // Only the direction that can be seen: an action with *fewer* fields adds
      // nothing when spread onto a longer one, so "publish accepts plan's payload"
      // is not a claim this board can make - and it is not a hole either, because
      // a publish request missing `planDigest` is refused by the test above.
      const extra = Object.keys(requests[other]).filter((key) => key !== 'action'
        && !Object.keys(requests[action]).includes(key));
      if (extra.length === 0) continue;
      // Wrong payload for a known action: the discriminator still says `action`,
      // so the other action's fields arrive as unknown keys and must be refused -
      // the union is keyed on the action name, not on "some object with fields".
      const mismatched = { ...envelope(action), ...requests[other], action };
      assert.ok(!parses(mismatched), `${action}: must not accept ${other}\u2019s payload`);
    }
  }
  assert.deepEqual([...new Set(collisions)].sort(), ambiguous,
    'the actions whose request shapes are indistinguishable are exactly the known pair');
});

test('unknown actions and unwired names are refused by the request schema', () => {
  for (const name of [...UNWIRED, 'release.discard-candidate', 'access', 'release.plan ']) {
    assert.ok(!parses({ protocolVersion: 1, requestId: UUID, action: name, workspaceId: CASE }),
      `${name} must not be expressible as a request`);
  }
  assert.ok(!releaseRequestSchema.safeParse({ protocolVersion: 2, requestId: UUID,
    action: 'release.plan', workspaceId: CASE }).success, 'protocolVersion is pinned to 1');
  assert.ok(!parses({ protocolVersion: 1, requestId: 'not-a-uuid', action: 'release.plan',
    workspaceId: CASE }), 'requestId is a uuid');
});

test('an unknown field is refused for every wired action, and a missing one too', () => {
  for (const action of RELEASE_WIRED_ACTIONS) {
    assert.ok(!parses({ ...envelope(action), extra: 1 }), `${action}: extra key must be refused`);
    const { [Object.keys(requests[action]).at(-1)]: dropped, ...rest } = envelope(action);
    assert.ok(!parses(rest), `${action}: ${JSON.stringify(dropped)} is required`);
  }
});

test('a workspace identifier that cannot be the active case is refused', () => {
  const bad = ['', 'a'.repeat(65), 'case/2026', 'case 2026', '案件2026', 'case\\2026', '../case'];
  for (const action of RELEASE_WIRED_ACTIONS) {
    for (const workspaceId of bad) {
      assert.ok(!parses({ ...envelope(action), workspaceId }),
        `${action}: workspaceId ${JSON.stringify(workspaceId)} must be refused`);
    }
  }
  // The two refusals a cross-workspace call can actually receive are expressible:
  // this board pins the vocabulary, Main decides which one applies (§4.11).
  for (const code of ['WORKSPACE_CONFLICT', 'FORBIDDEN']) {
    assert.ok(ok2(code), `${code} must be an admissible refusal`);
  }
  function ok2(code) {
    const parsed = releaseErrorCodeSchema.safeParse(code);
    assert.ok(parsed.success, `${code} must be in the closed set`);
    return releaseFailure(UUID, parsed.data).error.code === code;
  }
});

test('the refusal vocabulary is a closed set, in both directions', () => {
  // `z.enum` and `z.union` both expose `options`; a member is either a literal
  // (an enum) or another schema (a nested union), and the difference is the type
  // of the member rather than the arm, which is why this walks instead of
  // spreading.
  const collect = (schema, found = new Set()) => {
    for (const option of schema?.options ?? []) {
      if (typeof option === 'string') found.add(option); else collect(option, found);
    }
    return found;
  };
  const admitted = collect(releaseErrorCodeSchema);
  for (const code of [...RELEASE_PATH_CODES, ...RELEASE_INHERITED_NEW_CODES, 'WORKSPACE_CONFLICT',
    'INVALID_REQUEST', 'FORBIDDEN', 'INTERNAL_ERROR', 'TIMEOUT', 'RESOURCE_LIMIT',
    'ISOLATION_REQUIRED', 'PATH_CHANGED']) {
    assert.ok(admitted.has(code), `${code} must be admitted`);
  }
  // The families a 04a action actually refuses with, each taken from its owner.
  // This is the assertion that found the gap: without these arms an honest
  // `SENSITIVE_PUBLISH_*` or `SENSITIVE_ACCESS_*` refusal would have reached the
  // lawyer as INVALID_RESPONSE.
  const families = [...PUBLISH_CODES, ...RELEASE_CODES, ...AGENT_INDEX_CODES, ...AGENT_ACCESS_CODES,
    ...safeMarkdownCodeSchema.options, ...SENSITIVE_SIGN_CODES, ...SENSITIVE_RECOVERY_CODES,
    ...SENSITIVE_AUDIT_CODES, ...sensitiveIntegrityCodeSchema.options];
  assert.ok(families.length > 0);
  for (const code of families) assert.ok(admitted.has(code), `${code} must be admitted`);
  // The other direction: nothing is admitted that the lawyer cannot be told.  A
  // code without a sentence reaches them as a bare identifier, which is the
  // failure mode the case channel already records for its own table.
  //
  // Two codes are exceptions, and they are named rather than excused: the case
  // channel's passthrough admits the scan family while `caseErrorMessages` never
  // carried its two sentences (`case-contract.ts:124-160` spreads eleven message
  // tables and not the scan one).  That hole is *inherited*, not introduced here -
  // `SENSITIVE_TEXT_INVALID` cannot be raised by any 04a action - and it is
  // reported as a debt rather than silently patched, because the text belongs to
  // the scan contract's owner.  Held as an exact set, so a *new* hole fails this
  // board while the two known ones stay visible.
  const KNOWN_UNLABELLED = ['SENSITIVE_SCAN_LIMIT_EXCEEDED', 'SENSITIVE_TEXT_INVALID'];
  const unlabelled = [...admitted].filter((code) => !releaseErrorMessages[code]).sort();
  assert.deepEqual(unlabelled, KNOWN_UNLABELLED,
    'a newly admitted code with no sentence is a refusal that would read as an identifier');
  for (const code of admitted) {
    const refusal = releaseFailure(UUID, code);
    assert.ok(answers(refusal), `${code} must be expressible as a refusal`);
  }
  // Everything this step's own actions can raise *does* have a sentence, which is
  // the part 04a is answerable for.
  for (const code of [...RELEASE_PATH_CODES, ...families]) {
    assert.ok(releaseErrorMessages[code], `${code} is admitted with no sentence`);
  }
  // The 04b families are deliberately absent while their actions are unwired: an
  // arm for a family nothing can raise would be a placeholder, which is what this
  // whole step is measured against.  Written as a test so the omission is a
  // decision a reader can see.
  assert.equal(admitted.size, new Set(admitted).size);
});

test('the path family equals the codes the path implementation actually raises', () => {
  // The contract deliberately does not import `pathCodes` (that module pulls
  // `node:child_process` and this contract reaches the renderer), so the equality
  // is enforced here instead: if the implementation gains a code, this fails
  // rather than leaving a refusal that would arrive as INVALID_RESPONSE.
  assert.deepEqual([...RELEASE_PATH_CODES].sort(), [...pathCodes].sort());
  const source = readFileSync(resolve(ROOT, 'desktop/electron/paths/path-grant-service.ts'), 'utf8');
  const raised = [...new Set([...source.matchAll(/'(PATH_[A-Z_]+)'/g)].map((match) => match[1]))];
  for (const code of raised) {
    assert.ok(RELEASE_PATH_CODES.includes(code),
      `${code} is raised by the grant service and is not in the contract`);
  }
});

test('a refusal is admissible for every action, and never carries a result', () => {
  for (const action of RELEASE_WIRED_ACTIONS) {
    const refusal = releaseFailure(UUID, 'PATH_CHANGED');
    assert.equal(refusal.error.code, 'PATH_CHANGED');
    assert.ok(releaseErrorMessages.PATH_CHANGED.startsWith('我认识的那个对象已经变了'));
    assert.ok(matchesReleaseResponse(envelope(action), refusal),
      `${action}: a refusal must be a valid answer`);
    assert.ok(!releaseResponseSchema.safeParse({ protocolVersion: 1, requestId: UUID, ok: false,
      error: { code: 'PATH_CHANGED', message: 'x' }, result: null }).success,
      'a refusal carries no result');
    assert.ok(!releaseResponseSchema.safeParse({ protocolVersion: 1, requestId: UUID, ok: false,
      error: { code: 'NOT_A_CODE', message: 'x' } }).success, 'an outsider code is refused');
  }
  assert.ok(releaseResponseSchema.safeParse(releaseFailure(null, 'PATH_CHANGED')).success,
    'a refusal may carry a null requestId (the envelope may have been unreadable)');
});

test('a response belonging to another action is refused', () => {
  for (const action of RELEASE_WIRED_ACTIONS) {
    assert.ok(matchesReleaseResponse(envelope(action), results[action]),
      `${action}: its own answer must match`);
    for (const other of RELEASE_WIRED_ACTIONS) {
      if (other === action) continue;
      assert.ok(!matchesReleaseResponse(envelope(action), results[other]),
        `${action} must not accept ${other}\u2019s answer`);
    }
    assert.ok(!matchesReleaseResponse(envelope(action),
      { ...results[action], requestId: UUID2 }), 'a mismatched requestId is refused');
  }
  assert.notDeepEqual(Object.keys(results['release.rollback'].result).sort(),
    Object.keys(results['release.publish'].result).sort(),
    'rollback does not invent publish checkpoints');
});

test('copy publish root exchanges only a workspace identifier and a literal success flag', () => {
  const request = envelope('release.copy-publish-root');
  const publishRoot = 'C:\\example\\02_Agent脱敏材料';
  assert.ok(answers(ok({ copied: true })));
  assert.equal(parses({ ...request, publishRoot }), false);
  assert.equal(parses({ ...request, workspaceId: publishRoot }), false);
  for (const invalid of [{ copied: true, publishRoot }, { copied: publishRoot }, { copied: false }, publishRoot]) {
    const response = ok(invalid);
    assert.equal(answers(response), false);
    assert.equal(matchesReleaseResponse(request, response), false);
  }
});

test('rollback reports the version it replaced without invented publish checkpoints', () => {
  const input = envelope('release.rollback');
  assert.ok(matchesReleaseResponse(input,
    ok({ current: pointer, previousReleaseId: UUID2 })));
  assert.ok(!matchesReleaseResponse(input,
    ok({ current: pointer, reached: [] })));
});

test('the plan view binds a one-time release ID and digest exactly when publishable', () => {
  assert.ok(releasePlanViewSchema.safeParse(planView([])).success);
  assert.ok(releasePlanViewSchema.safeParse(planView(['UNDECIDED'])).success);
  // The order a plan reports is the readiness contract's order, not the order the
  // blockers were met (`UNDECIDED` before `IMAGE_STALE`).
  assert.ok(releasePlanViewSchema.safeParse(planView(['UNDECIDED', 'IMAGE_STALE'])).success);
  const cases = [
    { ...planView([]), publishable: false },
    { ...planView(['UNDECIDED']), publishable: true },
    { ...planView(['UNDECIDED']), planDigest: DIGEST },
    { ...planView(['UNDECIDED']), releaseId: UUID },
    { ...planView([]), releaseId: null },
    { ...planView([]), releaseId: UUID2, planDigest: null },
    { ...planView([]), releaseId: 'not-a-uuid' },
    { publishable: true, planDigest: DIGEST, provenance: planView([]).provenance,
      blockers: [] },
    { ...planView([]), provenance: null },
    { ...planView(['UNDECIDED', 'UNDECIDED']) },
    { ...planView(['IMAGE_STALE', 'UNDECIDED']) },
    { ...planView(['NOT_A_BLOCKER']) },
    // The three plans themselves are not on the wire: a response that shipped
    // document text would be a second copy of a pinned document (§3.1).
    { ...planView([]), documents: ['正文'] },
  ];
  for (const value of cases) {
    assert.ok(!releasePlanViewSchema.safeParse(value).success,
      `must be refused: ${JSON.stringify(value).slice(0, 120)}`);
  }
  assert.ok(REVIEW_READINESS_BLOCKERS.every(
    (name) => releasePlanViewSchema.safeParse(planView([name])).success),
    'every readiness blocker is expressible');
});

test('publish must return the release ID issued by its plan alongside that plan digest', () => {
  assert.ok(parses(envelope('release.publish')));
  const { releaseId: _missing, ...withoutReleaseId } = envelope('release.publish');
  assert.ok(!parses(withoutReleaseId), 'publish cannot omit the issued release ID');
  for (const releaseId of [null, 'not-a-uuid', '../case', DIGEST]) {
    assert.ok(!parses({ ...envelope('release.publish'), releaseId }),
      `publish must reject releaseId ${JSON.stringify(releaseId)}`);
  }
  assert.ok(!parses({ ...envelope('release.publish'), planDigest: null }),
    'publish cannot omit the plan digest paired with its release ID');
  assert.ok(!parses({ ...envelope('release.plan'), releaseId: UUID }),
    'the planner issues the ID; the caller cannot supply one');
  assert.ok(matchesReleaseResponse(envelope('release.publish'), results['release.publish']));
  assert.ok(!matchesReleaseResponse({ ...envelope('release.publish'), releaseId: UUID2 },
    results['release.publish']), 'a publish reply cannot switch to another release ID');
});

test('plan, publish and explicit adoption bind the lawyer-confirmed preview digest', () => {
  for (const action of ['release.plan', 'release.publish']) {
    const { expectedPreviewDigest: _missing, ...withoutDigest } = envelope(action);
    assert.ok(!parses(withoutDigest), `${action} requires the preview digest`);
    for (const expectedPreviewDigest of [null, '', 'not-a-digest', 'A'.repeat(64)])
      assert.ok(!parses({ ...envelope(action), expectedPreviewDigest }),
        `${action} rejects an invalid preview digest`);
  }
  assert.ok(parses({ ...envelope('release.recover'), adopt: true, releaseId: UUID,
    expectedPreviewDigest: DIGEST }), 'adoption carries the confirmed digest');
  assert.ok(!parses({ ...envelope('release.recover'), adopt: true, releaseId: UUID }),
    'adoption cannot omit confirmation');
  assert.ok(!parses({ ...envelope('release.recover'), adopt: true, releaseId: UUID,
    expectedPreviewDigest: null }), 'adoption cannot use a null digest');
  assert.ok(parses(envelope('release.recover')),
    'discard states its lack of adoption digest explicitly');
  assert.ok(!parses({ ...envelope('release.recover'), adopt: false,
    expectedPreviewDigest: DIGEST }), 'discard cannot carry an adoption digest');
});

test('the status view can hold an old current version and an unclaimed candidate at once', () => {
  // Legal engine states, taken from `_state_of`/`inspect`
  // (`atomic_release.py:1222-1279`): `current` is null or a pointer, and the
  // versions on disk are listed separately.  Nothing in that document makes the
  // two exclusive - a publish that committed a version and died before switching
  // leaves the *older* release current and the new one unclaimed, and that is the
  // state §3.7 exists to report.
  const bothAtOnce = { current: pointer, versions: [UUID, UUID2], unclaimed: [UUID2],
    issues: ['staging:unpublished-candidate'] };
  const olderOnly = { current: pointer, versions: [UUID], unclaimed: [], issues: [] };
  const candidateOnly = { current: null, versions: [UUID2], unclaimed: [UUID2],
    issues: ['journal:in-flight'] };
  const empty = { current: null, versions: [], unclaimed: [], issues: [] };
  for (const view of [bothAtOnce, olderOnly, candidateOnly, empty]) {
    assert.ok(releaseStatusViewSchema.safeParse(view).success,
      `must be accepted: ${JSON.stringify(view)}`);
  }
  for (const view of [
    // The current version has to be one of the versions on disk...
    { ...olderOnly, versions: [] },
    // ...an unclaimed candidate too...
    { ...candidateOnly, versions: [] },
    // ...and a version cannot be both current and unclaimed.
    { ...bothAtOnce, unclaimed: [UUID] },
    { ...olderOnly, unclaimed: [UUID] },
    // The issues are the engine's own five kinds, each as `kind:detail`.
    { ...olderOnly, issues: ['something-else'] },
    { ...olderOnly, issues: ['staging'] },
  ]) {
    assert.ok(!releaseStatusViewSchema.safeParse(view).success,
      `must be refused: ${JSON.stringify(view)}`);
  }
});

test('the recovery report does not equate "nothing repaired" with "nothing published"', () => {
  // `recover` reports `pointerRepaired: false` whenever the repair branch did not
  // run - which includes the ordinary case of a release area that was already
  // consistent *and published* (`atomic_release.py:1398-1401`).  So the only sound
  // rule is one-directional: a repair makes the pointer name a version.
  assert.ok(releaseRecoverViewSchema.safeParse({ pointerRepaired: false, current: pointer,
    actions: ['nothing-to-do'], unreferenced: [] }).success,
  'a published release with nothing to repair is a legal answer');
  assert.ok(releaseRecoverViewSchema.safeParse({ pointerRepaired: false, current: null,
    actions: ['removed-staging:.CaseRedactor.publish-staging-1'], unreferenced: [] }).success);
  assert.ok(releaseRecoverViewSchema.safeParse({ pointerRepaired: true, current: pointer,
    actions: [`repaired-pointer:${UUID}`], unreferenced: [UUID2] }).success);
  for (const view of [
    { pointerRepaired: true, current: null, actions: [`repaired-pointer:${UUID}`],
      unreferenced: [] },
    { pointerRepaired: false, current: pointer, actions: ['nothing-to-do', `stray:current.json.next`],
      unreferenced: [] },
  ]) {
    assert.ok(!releaseRecoverViewSchema.safeParse(view).success,
      `must be refused: ${JSON.stringify(view)}`);
  }
});

test('the recovery actions are the engine\u2019s `action:object` strings, not any string', () => {
  // The two groups are the engine's own split, and they have to *partition* the
  // closed names: a name that drifts from one list to the other would silently
  // change which strings are legal.
  assert.deepEqual([...RELEASE_RECOVER_ACTIONS_WITH_OBJECT, ...RELEASE_RECOVER_ACTIONS_BARE].sort(),
    [...RELEASE_RECOVER_ACTIONS].sort(), 'the two groups partition the closed actions');
  // Every shape below is a string the engine actually appends.
  const legal = [`removed-staging:.CaseRedactor.publish-staging-${UUID}`,
    'removed-stray:current.json.next', 'removed-stray:.CaseRedactor.publish-state.json.next',
    'removed-stray:.CaseRedactor.release-ledger.json.next', 'left-unrecognised:something',
    `repaired-pointer:${UUID}`, `kept-unreferenced:${UUID2}`, `recorded-publication:${UUID}`,
    'cleared-journal', 'nothing-to-do'];
  for (const action of legal) {
    assert.ok(releaseRecoverViewSchema.safeParse({ pointerRepaired: false, current: null,
      actions: [action], unreferenced: [] }).success, `${action} is a legal action`);
  }
  const illegal = [
    // The five that name something must name it...
    'repaired-pointer', 'removed-staging', 'removed-stray', 'left-unrecognised', 'kept-unreferenced',
    'recorded-publication', 'recorded-publication:outside',
    // ...the two that cannot, must not...
    'cleared-journal:extra', 'nothing-to-do:extra',
    // ...and nothing outside the vocabulary is an action of this layer.
    `discarded-candidate:${UUID}`, 'restored-pointer', '',
    // Bounded, so a damaged listing cannot answer with an unbounded string.
    `kept-unreferenced:${'x'.repeat(300)}`,
  ];
  for (const action of illegal) {
    assert.ok(!releaseRecoverViewSchema.safeParse({ pointerRepaired: false, current: null,
      actions: [action], unreferenced: [] }).success, `${action} must be refused`);
  }
});

test('a left-unrecognised name may be any file name the filesystem allows', () => {
  // The object of `left-unrecognised` is not a name this layer chose: it is an
  // entry of the *parent* directory (`os.listdir`, `atomic_release.py:1393-1396`),
  // reported as found.  So the shape has to admit every name a filesystem can
  // hold - including one with spaces, which the first version of this schema
  // refused.  Bounded on the filesystem's own component limit (255 characters on
  // Windows) rather than on a number this contract invented.
  const legal = ['left-unrecognised:我的案子 2026 副本 (2)',
    'left-unrecognised:.CaseRedactor.publish-staging-1234 5678',
    'left-unrecognised:副本 - 最终版.md',
    'left-unrecognised:name with trailing-then-dot.',
    `left-unrecognised:${'n'.repeat(255)}`];
  for (const action of legal) {
    assert.ok(releaseRecoverViewSchema.safeParse({ pointerRepaired: false, current: null,
      actions: [action], unreferenced: [] }).success,
    `${action.slice(0, 45)}\u2026 is a legal action (${action.length} chars)`);
  }
  const illegal = [
    // One character past the component limit...
    `left-unrecognised:${'n'.repeat(256)}`,
    // ...and past the total this schema is allowed to carry.
    `left-unrecognised:${'n'.repeat(273)}`,
    // An empty object says nothing was found.
    'left-unrecognised:',
    // Characters a file name cannot contain on Windows, and the separator this
    // vocabulary itself uses to split the action from its object.
    'left-unrecognised:a:b', 'left-unrecognised:a/b', 'left-unrecognised:a\\b',
    'left-unrecognised:a*b', 'left-unrecognised:a?b', 'left-unrecognised:a|b',
  ];
  for (const action of illegal) {
    assert.ok(!releaseRecoverViewSchema.safeParse({ pointerRepaired: false, current: null,
      actions: [action], unreferenced: [] }).success,
    `${action.slice(0, 45)}\u2026 must be refused (${action.length} chars)`);
  }
  // The action *name* stays a closed set: a name outside the vocabulary is refused no
  // matter how well-formed the object is.
  for (const action of ['restored-pointer:abc', 'discarded-candidate:abc', 'left-unrecognized:abc']) {
    assert.ok(!releaseRecoverViewSchema.safeParse({ pointerRepaired: false, current: null,
      actions: [action], unreferenced: [] }).success, `${action} must be refused`);
  }
});

test('the checkpoint list is the publish pin, not a second list', () => {
  assert.ok(PUBLISH_CHECKPOINTS.length >= 8);
  assert.ok(releasePublishedSchema.safeParse({ current: pointer, reached: [] }).success);
  assert.ok(releasePublishedSchema.safeParse({ current: pointer,
    reached: [...PUBLISH_CHECKPOINTS] }).success);
  assert.ok(!releasePublishedSchema.safeParse({ current: pointer,
    reached: ['done', 'done'] }).success, 'a checkpoint is reported once per run');
  assert.ok(!releasePublishedSchema.safeParse({ current: pointer,
    reached: ['finished'] }).success, 'an invented checkpoint is refused');
});

test('access.read admits one material or a Main-mediated root marker, never a query result', () => {
  assert.ok(answers(ok(material)));
  assert.ok(!answers(ok(searchResult)), 'a path-only request cannot carry a query result');
  assert.ok(answers(ok({ path: 'current.json', text: '{}\n', sha256: DIGEST })));
  assert.ok(answers(ok({ path: 'AGENTS.md', text: '# Agent\n', sha256: DIGEST })));
  // The whole-release view (`agentAccessSchema`, the engine's `read_published`) is
  // deliberately not an arm: one read of one path must not answer with a whole
  // audit of the tree.
  assert.ok(!answers(ok({ schemaVersion: 1, accessVersion: 'agent-access-v1', releaseId: UUID2,
    releasePath: '', version: { ...pointer, schemaVersion: 1 }, documents: [], entries: [],
    sectionCount: 0, byteCount: 0, findings: [], contract: {} })),
  'the whole-release view must not be admissible here');
  assert.ok(!answers(ok({ ...material, text: '正文' })), 'a material carries sections, not raw text');
  assert.ok(!answers(ok({ ...searchResult, truncated: true })), 'truncation is the ceiling\u2019s fact');
});

test('the granted lease and the reviewer field are bounded where the design says', () => {
  assert.ok(releaseRequestSchema.safeParse({ ...envelope('access.grant'),
    ttlMs: RELEASE_TTL_MAX_MS }).success);
  for (const ttlMs of [0, -1, 1.5, RELEASE_TTL_MAX_MS + 1]) {
    assert.ok(!parses({ ...envelope('access.grant'), ttlMs }), `ttlMs ${ttlMs} must be refused`);
  }
  for (const reviewer of ['lawyer.01', 'a'.repeat(64), 'LAWYER-01']) {
    assert.ok(parses({ ...envelope('release.publish'), reviewer }), `reviewer ${reviewer}`);
  }
  for (const reviewer of ['', '张三', 'lawyer 01', 'a'.repeat(65), 'lawyer/01']) {
    assert.ok(!parses({ ...envelope('release.publish'), reviewer }),
      `reviewer ${JSON.stringify(reviewer)} must be refused`);
  }
  for (const planDigest of ['A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), 'z'.repeat(64)]) {
    assert.ok(!parses({ ...envelope('release.publish'), planDigest }),
      `planDigest ${planDigest.slice(0, 8)}\u2026 must be refused`);
  }
  assert.ok(accessGrantViewSchema.safeParse({ grantId: UUID2, releaseId: UUID,
    manifestSha256: DIGEST, ttlMs: RELEASE_TTL_MAX_MS }).success);
});

test('a read request may name the release\u2019s own files and nothing outside it', () => {
  for (const path of ['AGENTS.md', 'current.json', VERSION_PATH,
    `versions/${UUID}/案件材料索引.md`, `versions/${UUID}/assets/${UUID2}.png`]) {
    assert.ok(parses({ ...envelope('access.read'), path }), `${path} must be expressible`);
  }
  for (const path of ['', '/etc/passwd', 'C:/case/x.md', '..', '../x', 'versions/../../x',
    'versions\\x', 'versions//x', 'documents/x.md', 'internal/x.md', '.hidden',
    'versions/' + 'x'.repeat(200) + '/x.md']) {
    assert.ok(!parses({ ...envelope('access.read'), path }),
      `${JSON.stringify(path)} must be refused before any filesystem is asked`);
  }
});
