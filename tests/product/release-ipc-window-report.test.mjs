import assert from 'node:assert/strict';
import test from 'node:test';
import { boundaryTraceOutcome, phaseOutcome, reportOutcome, requiredPhaseChecks, versionTransitionOutcome }
  from '../../tools/acceptance/release-ipc-window-report.mjs';

const runId = '94bcb799-4754-4d53-95d6-9c0bf95e44c4';
const secondId = 'e1caf2a9-0cb1-4170-8d70-415e4c3cbe86';
const transitions = (original) => ({ published: { current: {
  releaseId: secondId, manifestSha256: 'b'.repeat(64) } },
  rollback: { current: original, previousReleaseId: secondId },
  statusAfterRollback: { current: original },
  refusedAfterPublish: 'PATH_REVOKED', refusedAfterRollback: 'PATH_REVOKED',
  publishLeaseElapsedMs: 100, rollbackLeaseElapsedMs: 100, leaseTtlMs: 840_000,
  versionsBefore: [original.releaseId], versionsAfterPublish: [original.releaseId, secondId],
  versionsAfterRollback: [original.releaseId, secondId] });
const checked = (phase) => Object.fromEntries(requiredPhaseChecks[phase]
  .map((name) => [name, true]));
const verdict = (phase, checks = checked(phase)) => JSON.stringify({ task: 'WB-04a',
  phase, runId, status: 'passed', checks });
const boundaryTimeline = [
  { callId: '11111111-1111-4111-8111-111111111111', operation: 'release.handle',
    phase: 'entry', elapsedMs: 100 },
  { callId: '22222222-2222-4222-8222-222222222222',
    operation: 'case.withReleasePlanSnapshot', phase: 'entry', elapsedMs: 101 },
  { callId: '22222222-2222-4222-8222-222222222222',
    operation: 'case.withReleasePlanSnapshot', phase: 'exit', elapsedMs: 105,
    code: 'OK' },
  { callId: '11111111-1111-4111-8111-111111111111', operation: 'release.handle',
    phase: 'exit', elapsedMs: 106, code: 'OK' },
];

test('a legacy restart report cannot pass without rollback and version-change revocation', () => {
  const checks = checked('restart');
  for (const name of ['versionChangeRevokesGrant', 'rollbackThroughSidecar',
    'rollbackRevokesGrant', 'versionsPreservedAfterRollback']) delete checks[name];
  assert.equal(phaseOutcome(verdict('restart', checks), { code: 0 }, 'restart', runId).ok, false);
});

test('each real release window phase needs one exact positive verdict and zero exit', () => {
  for (const phase of Object.keys(requiredPhaseChecks)) {
    const exit = { code: 0, signal: null, timedOut: false };
    assert.equal(phaseOutcome(`ready\n${verdict(phase)}\n`, exit, phase, runId).ok, true);
    assert.equal(phaseOutcome(verdict(phase), { ...exit, code: 1 }, phase, runId).ok, false);
    assert.equal(phaseOutcome(verdict(phase), { ...exit, timedOut: true }, phase, runId).ok, false);
    assert.equal(phaseOutcome(verdict(phase).replace(runId, 'other'), exit, phase, runId).ok, false);
    assert.equal(phaseOutcome(`${verdict(phase)}\n${verdict(phase)}`, exit, phase, runId).ok, false);
    assert.equal(phaseOutcome(verdict(phase, { ...checked(phase), skipped: true }),
      exit, phase, runId).ok, false);
    const short = { ...checked(phase) }; delete short[requiredPhaseChecks[phase][0]];
    assert.equal(phaseOutcome(verdict(phase, short), exit, phase, runId).ok, false);
  }
  assert.equal(phaseOutcome('', { code: 0 }, 'unknown', runId).ok, false);
});

test('whole report binds bytes, process restart, source and cleanup', () => {
  const digest = 'a'.repeat(64);
  const phases = Object.keys(requiredPhaseChecks).map((phase, index) => ({ phase,
    exitCode: 0, pid: 100 + index, checks: checked(phase), boundaryTimeline,
    readings: phase === 'publish'
      ? { published: { current: { releaseId: runId, manifestSha256: digest } } }
      : { status: { current: { releaseId: runId, manifestSha256: digest } },
        transitions: transitions({ releaseId: runId, manifestSha256: digest }) } }));
  const report = { task: 'WB-04a', runId, status: 'passed', phases,
    sourceHashes: { 'desktop/electron/release/release-controller.ts': digest,
      'desktop/electron/workspace/recovery-io.ts': digest,
      'desktop/electron/case/region-artifact-store.ts': digest },
    sourceHashesAfter: { 'desktop/electron/release/release-controller.ts': digest,
      'desktop/electron/workspace/recovery-io.ts': digest,
      'desktop/electron/case/region-artifact-store.ts': digest },
    cleanup: { absent: true, nativeJournalCount: 0, caseLeaseCount: 0 }, failure: null,
    coverage: { implemented: ['release.plan', 'release.publish', 'release.status',
      'release.rollback', 'access.grant', 'access.read', 'access.revoke'],
      excluded: ['checkpoint interruption', 'out-of-band source tamper'] } };
  assert.equal(reportOutcome(report).ok, true);
  const recoveryOmitted = structuredClone(report);
  delete recoveryOmitted.sourceHashes['desktop/electron/workspace/recovery-io.ts'];
  delete recoveryOmitted.sourceHashesAfter['desktop/electron/workspace/recovery-io.ts'];
  assert.equal(reportOutcome(recoveryOmitted).ok, false, 'bounded recovery IO omitted from both snapshots');
  const omitted = structuredClone(report);
  delete omitted.sourceHashes['desktop/electron/case/region-artifact-store.ts'];
  delete omitted.sourceHashesAfter['desktop/electron/case/region-artifact-store.ts'];
  assert.equal(reportOutcome(omitted).ok, false, 'region artifact source omitted from both snapshots');
  assert.equal(reportOutcome({ ...report, phases: phases.slice(1) }).ok, false);
  assert.equal(reportOutcome({ ...report, phases: phases.map((p) => ({ ...p, pid: 100 })) }).ok, false);
  assert.equal(reportOutcome({ ...report, phases: phases.map((p) => p.phase === 'restart'
    ? { ...p, readings: { status: { current: { releaseId: runId,
      manifestSha256: 'b'.repeat(64) } } } } : p) }).ok, false);
  assert.equal(reportOutcome({ ...report, sourceHashesAfter: {
    'desktop/electron/release/release-controller.ts': 'b'.repeat(64) } }).ok, false);
  assert.equal(reportOutcome({ ...report, cleanup: { absent: false } }).ok, false);
  assert.equal(reportOutcome({ ...report, cleanup: { absent: true } }).ok, false);
  assert.equal(reportOutcome({ ...report, cleanup: { absent: true, nativeJournalCount: 1 } }).ok, false);
  assert.equal(reportOutcome({ ...report, cleanup: { absent: true, nativeJournalCount: 0, caseLeaseCount: 1 } }).ok, false);
  assert.equal(reportOutcome({ ...report, status: 'failed' }).ok, false);
  assert.equal(reportOutcome({ ...report, coverage: { ...report.coverage,
    excluded: [] } }).ok, false);
  assert.equal(reportOutcome({ ...report, phases: phases.map((p, i) => i
    ? { ...p, boundaryTimeline: [] } : p) }).ok, false);
});

test('rollback evidence needs the exact identities, live leases and preserved version set', () => {
  const original = { releaseId: runId, manifestSha256: 'a'.repeat(64) };
  const good = transitions(original);
  assert.equal(versionTransitionOutcome(original, good).ok, true);
  for (const changed of [undefined, { ...good, rollback: { ...good.rollback, previousReleaseId: runId } },
    { ...good, statusAfterRollback: { current: good.published.current } },
    { ...good, refusedAfterPublish: 'PATH_EXPIRED' },
    { ...good, refusedAfterRollback: 'PATH_CHANGED' },
    { ...good, publishLeaseElapsedMs: good.leaseTtlMs },
    { ...good, rollbackLeaseElapsedMs: undefined },
    { ...good, versionsAfterPublish: [secondId] },
    { ...good, versionsAfterRollback: [runId] },
    { ...good, versionsAfterRollback: [runId, secondId, secondId] }])
    assert.equal(versionTransitionOutcome(original, changed).ok, false);
});

test('boundary trace pairs entry with exit and contains no payload or path', () => {
  assert.equal(boundaryTraceOutcome(boundaryTimeline).ok, true);
  const grantSpan = [
    { callId: '33333333-3333-4333-8333-333333333333',
      operation: 'path-grant.grantPlanner', phase: 'entry', elapsedMs: 102 },
    { callId: '33333333-3333-4333-8333-333333333333',
      operation: 'path-grant.grantPlanner', phase: 'exit', elapsedMs: 103, code: 'OK' },
    { callId: '44444444-4444-4444-8444-444444444444',
      operation: 'path-grant.applyAcl', phase: 'entry', elapsedMs: 104 },
    { callId: '44444444-4444-4444-8444-444444444444',
      operation: 'path-grant.applyAcl', phase: 'exit', elapsedMs: 105, code: 'OK' },
  ];
  assert.equal(boundaryTraceOutcome([...boundaryTimeline, ...grantSpan]).ok, true);
  assert.equal(boundaryTraceOutcome([...boundaryTimeline,
    { ...grantSpan[0], operation: 'path-grant.privatePath' }]).ok, false);
  assert.equal(boundaryTraceOutcome(boundaryTimeline.slice(0, -1)).ok, false);
  assert.equal(boundaryTraceOutcome([{ ...boundaryTimeline[0], path: 'private' },
    ...boundaryTimeline.slice(1)]).ok, false);
  assert.equal(boundaryTraceOutcome([boundaryTimeline[0], boundaryTimeline[0],
    ...boundaryTimeline.slice(1)]).ok, false);
  assert.equal(boundaryTraceOutcome(boundaryTimeline.map((e) => e.phase === 'entry'
    ? e : { ...e, code: 'secret-path' })).ok, false);
});
