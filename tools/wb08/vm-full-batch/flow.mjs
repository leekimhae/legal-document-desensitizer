import assert from 'node:assert/strict';
import { SCOPE, validateImported, validateBatchStart, assessTerminal, markerRecord } from './policy.mjs';

export async function runImportParsePhase(manifest, port) {
  const outcomes = [];
  for (const group of ['positive', 'negative']) {
    await port.assertFresh(group, outcomes);
    const created = await port.create(group, SCOPE.groups[group]);
    assert.equal(created.ok, true, 'CREATE_FAILED');
    assert.equal(created.workspace?.caseLabel, SCOPE.groups[group].label, 'EXACT_CASE_LABEL');
    const workspaceId = created.workspace.workspaceId;
    const importReply = await port.import(group);
    assert.equal(importReply.workspace?.workspaceId, workspaceId, 'IMPORT_WORKSPACE');
    const imported = validateImported(group, importReply);
    await port.capture(group, 'imported');
    const record = group === 'positive' ? markerRecord(manifest, workspaceId, imported)
      : { runId: manifest.runId, candidateZipSha256: SCOPE.candidateZipSha256, hostBudgetReceiptSha256: manifest.hostBudgetReceiptSha256,
        workspaceId, imported, automaticRetryAllowed: false, state: 'NEGATIVE_PARSE_RESERVED' };
    await port.reserve(group, record);
    const started = await port.start(group, workspaceId, imported);
    const initial = validateBatchStart(workspaceId, imported, started.request, started.response);
    const terminal = await port.observe(group, initial);
    const routes = await port.readRoutes(group, workspaceId);
    const outcome = assessTerminal(group, workspaceId, imported, terminal, routes);
    outcomes.push(outcome);
    await port.capture(group, 'terminal');
    await port.record(outcome);
    if (!outcome.expectedShapeObserved) {
      const error = new Error('PHASE_STOPPED_AFTER_' + group.toUpperCase() + '_OUTCOME');
      error.outcomes = outcomes;
      throw error;
    }
  }
  return { status: 'IMPORT_PARSE_OBSERVED_REVIEW_REQUIRED', outcomes, reviewRequired: true };
}
