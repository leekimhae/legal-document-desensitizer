export function decide({ native, symlink, legacy }) {
  const passed = native.results.filter(row => row.passed && row.cleanupAbsent);
  const normal = passed.some(row => row.attack === 'clean-control' && row.outsideUnchanged);
  const nativeProtected = ['junction-after-inspect', 'hardlink-after-inspect'].every(attack =>
    passed.some(row => row.attack === attack && row.synchronized && row.refusal === 'PATH_LINK' &&
      row.outsideUnchanged && row.outsideBeforeSha256 === row.outsideAfterSha256 && row.handleReleased));
  const symlinkRow = symlink.results.find(row => row.attack === 'symlink-after-inspect');
  const symlinkProtected = symlink.sourceUnchanged && symlinkRow?.passed && symlinkRow.attackCreated &&
    symlinkRow.outsideUnchanged && symlinkRow.cleanupAbsent;
  const legacyRow = legacy.results.find(row => row.attack === 'hardlink-after-last-check');
  const legacyProtected = legacy.sourceUnchanged && legacyRow?.passed && legacyRow.lastCheckCount === 2 &&
    legacyRow.refusal !== null && legacyRow.outsideUnchanged && legacyRow.cleanupAbsent;
  const gates = [
    { id: 'Main-native-normal-and-replacement', status: native.sourceUnchanged && normal && nativeProtected ? 'passed' : 'failed' },
    { id: 'Main-native-file-symlink', status: symlinkProtected ? 'passed' :
      symlinkRow?.classification === 'environment-permission-blocked' && !symlinkRow.attackCreated ? 'blocked' : 'failed' },
    { id: 'retained-legacy-seal-replacement', status: legacyProtected ? 'passed' : 'failed' },
    { id: 'signature-truncated-distinct-code', status: legacy.truncationCode === 'SENSITIVE_SIGN_LEDGER_TRUNCATED' ? 'passed' : 'failed' },
    { id: 'all-new-io-entry-attacks-and-runtime-private-content', status: 'pending' },
  ];
  return { task: 'WB-05', status: 'incomplete', productionReady: false, gates,
    advanceToWB06: false,
    findings: [
      ...(!legacyProtected ? [{ id: 'WB05-01', scope: 'retained Python signature.seal, not proven product UI reachability',
        evidenceRunId: legacy.runId, outsideByteCount: legacyRow?.outsideByteCount ?? null }] : []),
      ...(legacy.truncationCode !== 'SENSITIVE_SIGN_LEDGER_TRUNCATED' ? [{ id: 'WB05-02',
        scope: 'signature half-line classification and corresponding UI/audit disposition', measuredCode: legacy.truncationCode }] : []),
    ] };
}
