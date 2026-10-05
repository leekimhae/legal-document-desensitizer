// A WB-04a claim requires both real Electron processes and stable source bytes.
export const requiredPhaseChecks = Object.freeze({
  publish: Object.freeze(['workspaceCreatedThroughRenderer', 'reviewAndSafePageCompleted',
    'unconfirmedPreviewBlocks', 'lawyerConfirmedPreview', 'planFromSidecar',
    'planJobCleaned', 'staleDigestZeroWrite', 'publishedThroughSidecar',
    'sameIntentPublicationReplay', 'publicationReplayPreservesGrant', 'caseSwitchRejectsOldCase', 'windowScreenshot']),
  restart: Object.freeze(['openedAfterRestart', 'statusMatchesPointer',
    'publishedManifestBytesVerified', 'publicationReplayAfterRestart', 'confirmationPersists', 'planJobCleaned',
    'grantBoundToCurrent', 'mainReadsBoundaryMarkers',
    'materialReadFromAppContainer', 'revokedGrantRefused',
    'versionChangeRevokesGrant', 'rollbackThroughSidecar', 'sameIntentRollbackReplay', 'rollbackReplayPreservesGrant',
    'rollbackRevokesGrant', 'versionsPreservedAfterRollback',
    'caseSwitchRevokesGrant', 'windowScreenshot']),
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keys = (v) => Object.keys(v).sort();
const complete = (phase, checks) => checks && typeof checks === 'object'
  && !Array.isArray(checks) && same(keys(checks), [...requiredPhaseChecks[phase]].sort())
  && requiredPhaseChecks[phase].every((name) => checks[name] === true);

export function versionTransitionOutcome(original, transition) {
  const fail = (message) => ({ ok: false, message });
  const pointer = (p) => p && /^[a-f0-9-]{36}$/u.test(p.releaseId)
    && /^[a-f0-9]{64}$/u.test(p.manifestSha256);
  if (!pointer(original) || !pointer(transition?.published?.current)
    || transition.published.current.releaseId === original.releaseId
    || !same(transition.rollback?.current, original)
    || transition.rollback.previousReleaseId !== transition.published.current.releaseId
    || !same(transition.statusAfterRollback?.current, original))
    return fail('publication or rollback identity mismatch');
  if (transition.refusedAfterPublish !== 'PATH_REVOKED'
    || transition.refusedAfterRollback !== 'PATH_REVOKED')
    return fail('version-bound grants were not revoked');
  if (transition.leaseTtlMs !== 840_000 ||
    [transition.publishLeaseElapsedMs, transition.rollbackLeaseElapsedMs].some((elapsed) =>
      !Number.isSafeInteger(elapsed) || elapsed < 0 || elapsed >= transition.leaseTtlMs))
    return fail('expired or unmeasured lease does not prove revocation');
  const before = transition.versionsBefore, published = transition.versionsAfterPublish,
    rolledBack = transition.versionsAfterRollback;
  const names = (v) => Array.isArray(v) && v.length && new Set(v).size === v.length
    && v.every((id) => /^[a-f0-9-]{36}$/u.test(id));
  if (!names(before) || !names(published) || !names(rolledBack)
    || !before.includes(original.releaseId)
    || !same([...published].sort(), [...before, transition.published.current.releaseId].sort())
    || !same([...rolledBack].sort(), [...published].sort()))
    return fail('version directories disappeared or changed unexpectedly');
  return { ok: true, message: '' };
}
const BOUNDARIES = new Set(['release.handle', 'case.withReleasePlanSnapshot',
  'case.handle.review.readiness', 'path-grant.grantPlanner',
  'path-grant.applyAcl']);

export function boundaryTraceOutcome(events) {
  const fail = (message) => ({ ok: false, message });
  if (!Array.isArray(events) || !events.length) return fail('boundary trace missing');
  const open = new Map();
  const seen = new Set();
  for (const event of events) {
    if (!event || typeof event !== 'object' || Array.isArray(event)
      || !BOUNDARIES.has(event.operation)
      || !/^[a-f0-9-]{36}$/u.test(event.callId)
      || !Number.isSafeInteger(event.elapsedMs) || event.elapsedMs < 0)
      return fail('invalid boundary event');
    if (event.phase === 'entry') {
      if (!same(keys(event), ['callId', 'elapsedMs', 'operation', 'phase'])
        || open.has(event.callId) || seen.has(event.callId))
        return fail('duplicate or verbose entry');
      open.set(event.callId, event);
      seen.add(event.callId);
    } else if (event.phase === 'exit' || event.phase === 'error') {
      const started = open.get(event.callId);
      if (!same(keys(event), ['callId', 'code', 'elapsedMs', 'operation', 'phase'])
        || !started || started.operation !== event.operation
        || started.elapsedMs > event.elapsedMs
        || !/^[A-Z][A-Z0-9_]{1,80}$/u.test(event.code))
        return fail('unmatched or verbose terminal event');
      open.delete(event.callId);
    } else return fail('unknown boundary phase');
  }
  if (open.size) return fail('incomplete boundary span');
  if (!events.some((event) => event.operation === 'release.handle')
    || !events.some((event) => event.operation === 'case.withReleasePlanSnapshot'))
    return fail('release or case snapshot not observed');
  return { ok: true, message: '' };
}

export function phaseOutcome(output, exit, phase, runId) {
  const lines = String(output).trim().split(/\r?\n/u);
  const tail = lines.slice(-12).join('\n');
  const fail = (reason) => ({ ok: false, message: `${phase}: ${reason}; exit=${String(exit.code)} `
    + `signal=${String(exit.signal ?? '')} timeout=${Boolean(exit.timedOut)}\n${tail}` });
  if (!Object.hasOwn(requiredPhaseChecks, phase)) return fail('unknown phase');
  if (exit.code !== 0 || exit.signal || exit.timedOut) return fail('process did not finish cleanly');
  const verdictLines = lines.filter((line) => line.startsWith('{"task":"WB-04a"'));
  if (verdictLines.length !== 1) return fail(`expected one verdict, saw ${verdictLines.length}`);
  let verdict;
  try { verdict = JSON.parse(verdictLines[0]); } catch { return fail('invalid verdict JSON'); }
  if (verdict.task !== 'WB-04a' || verdict.phase !== phase || verdict.runId !== runId
    || verdict.status !== 'passed') return fail('verdict identity or status mismatch');
  if (!complete(phase, verdict.checks)) return fail('required checks incomplete');
  return { ok: true, message: '', verdict };
}

export function reportOutcome(report) {
  const fail = (message) => ({ ok: false, message });
  if (!report || report.task !== 'WB-04a' || report.status !== 'passed'
    || report.failure !== null || !/^[a-f0-9-]{36}$/u.test(report.runId))
    return fail('report status or identity mismatch');
  const expected = Object.keys(requiredPhaseChecks);
  if (!Array.isArray(report.phases)
    || !same(report.phases.map((item) => item.phase), expected)
    || report.phases.some((item) => item.exitCode !== 0 || !Number.isInteger(item.pid)
      || !complete(item.phase, item.checks)
      || !boundaryTraceOutcome(item.boundaryTimeline).ok)
    || new Set(report.phases.map((item) => item.pid)).size !== expected.length)
    return fail('phase set, process identity, exit, or checks incomplete');
  const published = report.phases[0].readings?.published?.current;
  const restarted = report.phases[1].readings?.status?.current;
  if (!published || !restarted || !/^[a-f0-9-]{36}$/u.test(published.releaseId)
    || !/^[a-f0-9]{64}$/u.test(published.manifestSha256)
    || !same(restarted, published)) return fail('restart did not read published identity');
  const transitions = versionTransitionOutcome(published, report.phases[1].readings?.transitions);
  if (!transitions.ok) return fail(transitions.message);
  const before = report.sourceHashes, after = report.sourceHashesAfter;
  if (!before || !after || !Object.keys(before).length || !same(keys(before), keys(after))
    || !/^[a-f0-9]{64}$/u.test(before['desktop/electron/case/region-artifact-store.ts'] ?? '')
    || !/^[a-f0-9]{64}$/u.test(before['desktop/electron/workspace/recovery-io.ts'] ?? '')
    || Object.keys(before).some((name) => !/^[a-f0-9]{64}$/u.test(before[name])
      || before[name] !== after[name])) return fail('source binding changed or absent');
  if (report.cleanup?.absent !== true) return fail('temporary directory remains');
  if (report.cleanup.nativeJournalCount !== 0) return fail('native recovery is incomplete or unmeasured');
  if (report.cleanup.caseLeaseCount !== 0) return fail('case permission recovery is incomplete or unmeasured');
  if (!same(report.coverage, { implemented: ['release.plan', 'release.publish',
    'release.status', 'release.rollback', 'access.grant', 'access.read', 'access.revoke'],
    excluded: ['checkpoint interruption', 'out-of-band source tamper'] }))
    return fail('coverage statement drift');
  return { ok: true, message: '' };
}
