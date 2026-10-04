import { isDeepStrictEqual } from 'node:util';

export const discardWindowChecks = {
  setup: ['workspaceCreatedThroughRenderer', 'emptyStatusThroughSidecar'],
  pending: ['openedThroughRenderer', 'unpublishedCandidateVisible', 'pendingEvidencePreserved'],
  discard: ['openedThroughRenderer', 'discardThroughSidecar', 'pointerUnchanged', 'versionRetained'],
  restart: ['openedThroughRenderer', 'unpublishedCandidateVisible', 'pendingEvidencePreserved'],
};

export function discardWindowOutcome(report) {
  const fail = (message) => ({ ok: false, message });
  if (report?.status !== 'passed' || report.failure || report.cleanup?.absent !== true
    || report.cleanup.nativeJournalCount !== 0)
    return fail('run failed or cleanup incomplete');
  if (report.fixture?.checkpoint !== 'version-committed' || report.fixture.exitCode !== 70)
    return fail('first-publication fixture did not stop at version-committed');
  const names = Object.keys(discardWindowChecks);
  if (!Array.isArray(report.phases) || report.phases.length !== names.length
    || !isDeepStrictEqual(report.phases.map((item) => item.phase), names)
    || new Set(report.phases.map((item) => item.pid)).size !== names.length
    || report.phases.some((item) => !Number.isInteger(item.pid) || item.pid <= 0
      || item.exitCode !== 0 || item.signal || item.timedOut
      || !isDeepStrictEqual(Object.keys(item.checks ?? {}).sort(), discardWindowChecks[item.phase].toSorted())
      || Object.values(item.checks).some((value) => value !== true)))
    return fail('phase identity, clean exit or required checks missing');
  if (!report.sourceHashes || ['desktop/electron/window.ts',
    'desktop/electron/case/region-artifact-store.ts',
    'desktop/electron/workspace/recovery-io.ts',
    'desktop/electron/release/release-controller.ts', 'desktop/native/SidecarHost.cs',
    'python-core/desensitizer_core/sidecar_worker.py'].some((path) => !Object.hasOwn(report.sourceHashes, path))
    || Object.values(report.sourceHashes).some((value) => !/^[a-f0-9]{64}$/u.test(value))
    || !isDeepStrictEqual(report.sourceHashesAfter, report.sourceHashes))
    return fail('source binding changed or missing');
  if (report.evidencePreservedBeforeDiscard !== true || report.pointerUnchangedAfterDiscard !== true
    || report.versionsPreservedAfterDiscard !== true)
    return fail('pending evidence, pointer or committed versions changed');
  return { ok: true };
}
