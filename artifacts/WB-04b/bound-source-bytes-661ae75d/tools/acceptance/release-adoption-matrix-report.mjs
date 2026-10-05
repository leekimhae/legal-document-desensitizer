const sha = /^[a-f0-9]{64}$/u;
export const adoptionMatrixSources = ['desktop/electron/case/case-controller.ts',
  'desktop/electron/case/region-artifact-store.ts',
  'desktop/electron/paths/path-grant-service.ts', 'desktop/electron/paths/path-recovery.ts',
  'desktop/electron/workspace/recovery-io.ts',
  'desktop/electron/release/release-adoption-controller.ts',
  'desktop/electron/release/release-adoption-io.ts',
  'desktop/electron/release-adoption-matrix-acceptance.ts',
  'python-core/desensitizer_core/publish/atomic_release.py',
  'python-core/desensitizer_core/sidecar_worker.py',
  'out/native/SidecarHost.exe', 'out/preload/index.js'];
export const adoptionMatrixIds = ['decision', 'policy', 'safe-image', 'report',
  'manifest', 'provenance', 'pointer'];
const codes = {
  decision: ['SENSITIVE_RELEASE_PLAN_STALE'], policy: ['SENSITIVE_RELEASE_PLAN_STALE'],
  'safe-image': ['SENSITIVE_RELEASE_PLAN_STALE'],
  report: ['SENSITIVE_PUBLISH_CANDIDATE_DRIFT'],
  manifest: ['SENSITIVE_PUBLISH_NO_VERSION', 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT'],
  provenance: ['SENSITIVE_PUBLISH_CANDIDATE_DRIFT'],
  pointer: ['SENSITIVE_PUBLISH_POINTER_DRIFT'],
};
export function adoptionMatrixOutcome(report) {
  const fail = (message) => ({ ok: false, message });
  if (report?.status !== 'passed' || report.failure != null) return fail('matrix did not complete');
  if (!/^[a-f0-9-]{36}$/u.test(report.releaseId) || !sha.test(report.compiledSha256) ||
      report.phases?.length !== 2 || report.phases[0].phase !== 'prepare' ||
      report.phases[0].reviewedCasePrepared !== true || report.phases[1].phase !== 'matrix' ||
      report.phases.some((phase) => phase.exitCode !== 0 || phase.signal !== null ||
        phase.timedOut !== false || !Number.isInteger(phase.pid) || phase.pid < 1) ||
      report.phases[0].pid === report.phases[1].pid)
    return fail('real preparation or matrix process did not complete');
  const rows = report.rows;
  if (!Array.isArray(rows) || rows.length !== adoptionMatrixIds.length ||
      rows.some((row, index) => row.id !== adoptionMatrixIds[index]))
    return fail('seven distinct adoption injections are required');
  for (const row of rows) {
    if (row.response?.ok !== false || !codes[row.id].includes(row.response?.error?.code))
      return fail(`${row.id}: wrong named refusal`);
    if (row.id === 'safe-image' && !row.response.error.blockers?.some((code) =>
      ['IMAGE_NOT_RENDERED', 'IMAGE_STALE'].includes(code))) return fail('safe-image: missing image blocker');
    if (!Number.isInteger(row.mutation?.changedFiles) || row.mutation.changedFiles < 1 ||
        row.candidate?.present !== true || !sha.test(row.candidate.before) ||
        row.candidate.before !== row.candidate.after || !sha.test(row.pointer?.before) ||
        !sha.test(row.pointer.after)) return fail(`${row.id}: mutation or preservation was not measured`);
    if (row.id === 'pointer') {
      if (!sha.test(row.pointer.external) || row.pointer.before === row.pointer.external ||
          row.pointer.after !== row.pointer.external || row.pointer.externalWrites !== 1)
        return fail('pointer: external write was not distinguished from adoption');
    } else if (row.pointer.before !== row.pointer.after || row.pointer.externalWrites !== 0)
      return fail(`${row.id}: pointer changed`);
    if (row.nativeJournalCount !== 0) return fail(`${row.id}: native cleanup incomplete`);
  }
  if (report.positive?.pointerRepaired !== true || report.positive.statusCurrentId !== report.releaseId ||
      !report.positive.actions?.includes(`repaired-pointer:${report.releaseId}`))
    return fail('unchanged candidate was not successfully adopted');
  if (report.cleanup?.absent !== true || report.cleanup.nativeJournalCount !== 0)
    return fail('matrix owner tree or native journals remain');
  const before = report.sourceHashes, after = report.sourceHashesAfter;
  if (!before || !after || Object.keys(before).length < 10 ||
      adoptionMatrixSources.some((path) => !sha.test(before[path])) ||
      JSON.stringify(Object.keys(before).sort()) !== JSON.stringify(Object.keys(after).sort()) ||
      Object.keys(before).some((path) => !sha.test(before[path]) || before[path] !== after[path]))
    return fail('source bindings absent or changed');
  return { ok: true, message: '' };
}
