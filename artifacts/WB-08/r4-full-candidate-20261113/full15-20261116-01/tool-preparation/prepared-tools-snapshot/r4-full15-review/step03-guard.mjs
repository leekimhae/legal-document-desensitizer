// Host-only pure guards. Inputs must come from this round's preserved UI and
// independently verified current case bytes. This module sends no IPC/actions.
import { caseFailure, caseScanReceiptViewSchema, caseReviewSnapshotSchema } from '../../paddle-build/paddle-20261115-05/source/desktop/shared/case-contract.ts';
import { sensitiveCategoryCatalog, sensitiveResolutionReceiptSchema } from '../../paddle-build/paddle-20261115-05/source/desktop/shared/sensitive-contract.ts';
import { sourceBindingsSchema } from '../../paddle-build/paddle-20261115-05/source/desktop/shared/source-binding.ts';

const names = panel => (panel?.rows ?? []).map(row => row.name);
const alerts = panel => Array.isArray(panel?.alerts) ? panel.alerts : [];
const missingResolveError = caseFailure(null, 'SENSITIVE_REVIEW_INPUT_INVALID').error;
const missingResolveAlert = `${missingResolveError.message}（${missingResolveError.code}）`;
function sameSources(actual, expected) {
  const a = sourceBindingsSchema.safeParse(actual);
  const b = sourceBindingsSchema.safeParse(expected);
  return a.success && b.success && b.data.length === 6 && a.data.length === 6 &&
    a.data.every(source => b.data.some(wanted => source.documentId === wanted.documentId &&
      source.textSha256 === wanted.textSha256 && source.textLength === wanted.textLength));
}
export function validateCurrentScan(scanView, expectedSources) {
  const failures = [];
  const parsed = caseScanReceiptViewSchema.safeParse(scanView);
  if (!parsed.success) failures.push('SCAN_SCHEMA_INVALID');
  else if (parsed.data.stale || !parsed.data.receipt) failures.push('SCAN_NOT_CURRENT');
  else if (!sameSources(parsed.data.receipt.documents.map(({documentId,textLength,textSha256}) =>
    ({documentId,textLength,textSha256})), expectedSources)) failures.push('SCAN_SOURCE_BINDING_INVALID');
  return {valid:failures.length === 0, failures};
}
export function validateSnapshot(raw) {
  // Use only with an actual preserved response. Do not label a derived value as
  // original IPC. UI completion below does not claim raw response capture.
  return {valid:caseReviewSnapshotSchema.safeParse(raw).success};
}
export function evaluateStep03(input) {
  const failures = [];
  const check = (ok, name) => { if (!ok) failures.push(name); };
  const panels = input?.panels ?? {};
  const requirePanel = (key) => {
    const panel = panels[key];
    check(panel?.present === true && Array.isArray(panel.rows) && Array.isArray(panel.alerts), `FLOW_PANEL:${key}`);
    return panel;
  };
  const requireButton = (panel, name, enabled=true) => {
    const rows = (panel?.rows ?? []).filter(row => row.type === 'Button' && row.name === name);
    check(rows.length === 1 && rows[0].enabled === enabled && rows[0].offscreen === false, `FLOW_CONTROL:${name}`);
  };
  check(typeof input?.workspaceId === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.workspaceId) && input.workspaceId === input.expectedWorkspaceId,
    'WORKSPACE_BINDING');
  check(Array.isArray(panels.otherAlerts) && panels.otherAlerts.length === 0, 'OTHER_PANEL_ALERT');
  let status = 'BLOCKED';
  let pendingSnapshotAlerts = [];
  if (input?.phase === 'recognition-ready') {
    // App mounts recognition only on 02 and the review panels only on 03.
    for (const key of ['reviewActions', 'reviewSnapshot'])
      check(panels[key]?.present !== true && alerts(panels[key]).length === 0, `FLOW_WRONG_PAGE:${key}`);
    const panel = requirePanel('recognition');
    check(alerts(panel).length === 0, 'RECOGNITION_PANEL_ALERT');
    requireButton(panel, '运行本案识别');
    requireButton(panel, '保存类别选择', false);
    const choices = input.choices;
    check(Array.isArray(choices) && choices.length === sensitiveCategoryCatalog.categories.length &&
      new Set(choices.map(choice => choice.label)).size === choices.length &&
      choices.every(choice => choice.state === 'On' && choice.enabled === true), 'DEFAULT_SELECTION_NOT_READY');
    status = 'READY_FOR_SINGLE_RECOGNITION';
  } else if (input?.phase === 'group-preparation' || input?.phase === 'complete') {
    check(panels.recognition?.present !== true && alerts(panels.recognition).length === 0, 'FLOW_WRONG_PAGE:recognition');
    const refs = input.evidenceRefs;
    check(refs?.workspaceId === input.workspaceId && ['scan','resolve','parsedSources'].every(key =>
      typeof refs?.[key]?.path === 'string' && refs[key].path.length > 0 && /^[a-f0-9]{64}$/.test(refs[key].sha256)),
    'CURRENT_CASE_EVIDENCE_REFS_REQUIRED');
    const scan = validateCurrentScan(input.scanView, input.expectedSources);
    failures.push(...scan.failures);
    const actions = requirePanel('reviewActions');
    const snapshotPanel = requirePanel('reviewSnapshot');
    check(alerts(actions).length === 0, 'REVIEW_ACTIONS_PANEL_ALERT');
    requireButton(actions, '读取本案复核数据');
    if (input.phase === 'group-preparation') {
      // This is preparation, never Step3 PASS. No error-code whitelist exists:
      // a caller must retain and explicitly review the snapshot diagnosis while
      // independent current scan + missing resolve + actions readback establish
      // why a grouping action is available. Any actions/other-panel error blocks.
      check(input.resolveState === 'none', 'RESOLVE_MISSING_STATE_NOT_PROVEN');
      check(names(actions).includes('识别已有结果，尚无可读取的分组回执。'), 'FLOW_GROUP_PREPARATION_STATE');
      requireButton(actions, '生成初始跨文件分组');
      pendingSnapshotAlerts = [...alerts(snapshotPanel)];
      // Only the exact frozen None-branch message is consistent with the proven
      // missing resolve state. A transport/permission/schema/other diagnosis
      // remains a real failure. This scoped preparation never yields Step3 PASS.
      check(pendingSnapshotAlerts.every(message => message === missingResolveAlert), 'UNRELATED_SNAPSHOT_ALERT');
      status = 'PREPARATION_ONLY';
    } else {
      check(alerts(snapshotPanel).length === 0, 'SNAPSHOT_PANEL_ALERT');
      const resolution = sensitiveResolutionReceiptSchema.safeParse(input.resolveReceipt);
      check(input.resolveState === 'current' && resolution.success, 'RESOLVE_NOT_CURRENT_OR_INVALID');
      if (resolution.success) {
        check(sameSources(resolution.data.documents.map(({documentId,textLength,textSha256}) =>
          ({documentId,textLength,textSha256})), input.expectedSources), 'RESOLVE_SOURCE_BINDING_INVALID');
        const count = resolution.data.stats.mentionCount;
        check(names(snapshotPanel).includes('复核进度') && names(snapshotPanel).some(name =>
          typeof name === 'string' && new RegExp(`共\\s*${count}\\s*处发现`).test(name)), 'SNAPSHOT_SUCCESS_UI_MISSING');
      }
      check(names(actions).includes('跨文件分组与冲突'), 'GROUP_SUCCESS_UI_MISSING');
      status = 'UI_READY_FOR_REVIEW';
    }
  } else failures.push('UNSUPPORTED_PHASE');
  return {status:failures.length ? 'BLOCKED' : status, phase:input?.phase, workspaceId:input?.workspaceId,
    failures, step3Pass:false, pendingSnapshotAlerts,
    requiresSnapshotDiagnosisReview:input?.phase === 'group-preparation', evidenceRefs:input?.evidenceRefs,
    rawSnapshot:'NOT_CAPTURED_BY_THIS_UI_GUARD',
    limits:['Pure flow guard; does not send an action or authorize a retry.',
      'Expected sources must be independently derived from this case parsed text, never copied from scan.',
      'The caller must verify the referenced preserved bytes; references alone do not authenticate their contents.',
      'UI readiness does not replace current V2 lifecycle/grouping audit or complete R4 acceptance.']};
}
