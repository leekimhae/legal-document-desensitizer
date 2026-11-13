import assert from 'node:assert/strict';
import { win32 } from 'node:path';
import { createHash } from 'node:crypto';

export const SCOPE = Object.freeze({
  task: 'WB08-VM-FULL-BATCH-20261113',
  sourceCommit: '5c1108ac230d6e3c8e6edec9a8ff2bd92559b485',
  candidateZipSha256: 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a',
  softwareManifestSha256: '893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4',
  candidatePackageSha256: '0dd1b0328d3fc8d7d8d31251484de77bf0ba8c9de0802a2ddccf9be9b4d04f75',
  scanSha256: 'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba',
  bundleRoot: 'C:\\WB08独立验收-20261113\\WB08终测-20261112',
  softwareRoot: 'C:\\WB08独立验收-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
  evidenceRoot: 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\vm-full-batch-20261113',
  oncePath: 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\vm-full-batch-20261113.once.json',
  identity: 'DESKTOP-NTBK127\\小李',
  userProfile: 'C:\\Users\\小李',
  sessionId: 1,
  groups: Object.freeze({
    positive: Object.freeze({ label: 'WB08-VM-20261113-正例', publishParent: 'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-20261113\\正例' }),
    negative: Object.freeze({ label: 'WB08-VM-20261113-负例', publishParent: 'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-20261113\\负例' }),
  }),
});
export const IDENTITY = Object.freeze({ name: 'legal-document-desensitizer', version: '0.1.0', productName: '法律文书脱敏助手', main: './out/main/index.js' });
export const HELPERS = Object.freeze({
  '../../portable/journey/ui-controls.mjs': '2b583a67d7d70d3878d5973adfe308b874470253eb4b88a7734ea4cb4b81b680',
  '../../portable/journey/ui-ipc-observer.mjs': '7a46b4bf32987d44430cdf36f0a2ab4cbd6c0c3c469fbd2c23cb2e85b2f5a727',
  '../../portable/journey/capture-page.mjs': 'da321d2e48e162b9457a9e6c37bc15899bea06061b11f4c5ef90d1e1e0f5bc9b',
});
export const OWN_FILES = Object.freeze(['main.mjs', 'policy.mjs', 'flow.mjs', 'token-proof.ps1', 'package.json']);
// 5c1108ac desktop/shared/ipc-contract.ts: INVALID_PDF is the fixed corrupt-PDF input error.
export const NEGATIVE_INPUT_ERROR_CODES = Object.freeze(['INVALID_PDF']);
export const PRODUCTION_RUNTIME_DIRECTORIES = Object.freeze(['.sidecar-runtime', '.mineru-runtime', '.mineru-diagnostics']);
export const MATERIALS = Object.freeze([
  ['positive', '01-同名甲-合成.txt', 212, '2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'],
  ['positive', '02-同名乙-合成.txt', 250, 'f4ead3ba0e708c876cfdce4c86fbacc3e6d5aca961f33e02206a25d7e54a2650'],
  ['positive', '03-文书-合成.docx', 940, '7bbfd01f46fff43755a5fa0d2524fd40244972afeea8e2bd6680237921f1335d'],
  ['positive', '04-表格-合成.html', 324, '5bea7069fa032eb50be79a0c439896a5426c25886bdb5d7a720533c71d710ab5'],
  ['positive', '05-文字-合成.pdf', 2274, '338bc42529698becbfcee4773784565b56122a318b9d892fe8508d1d4b549e0b'],
  ['positive', '06-全新两页扫描-合成.pdf', 42675, SCOPE.scanSha256],
  ['negative', '07-损坏输入-负例.pdf', 35, 'd63ab23198027f33daf63b59151af6d2687766efdbc78a1336e2a62ce83baa30'],
].map(([group, name, bytes, sha256]) => Object.freeze({ group, name, bytes, sha256, relativePath: 'materials/' + group + '/' + name })));
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SHA = /^[a-f0-9]{64}$/u;
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const parseJsonDocument = bytes => JSON.parse(String(bytes).replace(/^\uFEFF/u, ''));
export const samePath = (a, b) => typeof a === 'string' && typeof b === 'string' && win32.resolve(a).toLowerCase() === win32.resolve(b).toLowerCase();
export function usableControl(node) {
  return !!node && typeof node.getClientRects === 'function' && node.getClientRects().length > 0 && !node.hidden && !node.disabled;
}
export function controlReadinessScript(selector) {
  return '(' + usableControl.toString() + ')(document.querySelector(' + JSON.stringify(selector) + '))';
}
export function cleanLaunchEnvironment(input) {
  const env = { ...input };
  for (const name of Object.keys(env)) if (['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'T011_SMOKE'].includes(name.toUpperCase())) delete env[name];
  return env;
}
export function assertPackageIdentity(value) {
  for (const [key, expected] of Object.entries(IDENTITY)) assert.equal(value?.[key], expected, 'CANDIDATE_IDENTITY_' + key);
}
export function validateRunManifest(value) {
  assert.equal(value?.schemaVersion, 1, 'RUN_MANIFEST_VERSION');
  assert.equal(value.task, SCOPE.task, 'RUN_TASK');
  assert.match(value.runId ?? '', UUID, 'RUN_ID');
  assert.equal(value.sourceCommit, SCOPE.sourceCommit, 'SOURCE_COMMIT');
  assert.equal(value.candidateZipSha256, SCOPE.candidateZipSha256, 'CANDIDATE_ZIP_SHA');
  assert.equal(value.softwareManifestSha256, SCOPE.softwareManifestSha256, 'SOFTWARE_MANIFEST_SHA');
  assert.equal(value.scanSha256, SCOPE.scanSha256, 'SCAN_SHA');
  assert.equal(value.attemptBudget, 1, 'ONE_ATTEMPT_ONLY');
  assert.equal(value.phase, 'import-parse-only', 'PHASE_SCOPE');
  assert.ok(win32.isAbsolute(value.hostBudgetReceiptPath ?? ''), 'HOST_BUDGET_RECEIPT_PATH');
  assert.match(value.hostBudgetReceiptSha256 ?? '', SHA, 'HOST_BUDGET_RECEIPT_SHA');
  for (const name of ['startupMs', 'actionMs', 'positiveBatchMs', 'negativeBatchMs', 'shutdownMs']) {
    assert.ok(Number.isSafeInteger(value.deadlines?.[name]) && value.deadlines[name] > 0 && value.deadlines[name] <= 7_200_000, 'EXPLICIT_OBSERVATION_DEADLINE_' + name);
  }
  assert.ok(value.deadlines.shutdownMs <= 120_000, 'SHUTDOWN_OBSERVATION_BOUND');
  assert.equal(value.inputs?.length, MATERIALS.length, 'SEVEN_FIXED_INPUTS');
  for (const expected of MATERIALS) {
    const matches = value.inputs.filter(row => row.relativePath === expected.relativePath);
    assert.equal(matches.length, 1, 'UNIQUE_INPUT_' + expected.name);
    const found = matches[0];
    assert.equal(found.sha256, expected.sha256, 'INPUT_SHA_' + expected.name);
    assert.equal(found.bytes, expected.bytes, 'INPUT_BYTES_' + expected.name);
    assert.equal(found.group, expected.group, 'INPUT_GROUP_' + expected.name);
  }
  assert.deepEqual(Object.keys(value.driverFiles ?? {}).sort(), [...OWN_FILES].sort(), 'EXACT_DRIVER_FILE_PINS');
  for (const digest of Object.values(value.driverFiles)) assert.match(digest, SHA, 'DRIVER_FILE_SHA');
  for (const name of ['selfcheck', 'network']) {
    assert.ok(win32.isAbsolute(value.prerequisites?.[name]?.path ?? ''), 'PREREQUISITE_PATH_' + name);
    assert.match(value.prerequisites[name].sha256 ?? '', SHA, 'PREREQUISITE_SHA_' + name);
  }
  assert.ok(['NETWORK_UNVERIFIED', 'RULES_ONLY', 'REVIEWED_APP_DENIAL_EVIDENCE'].includes(value.prerequisites.network.declaredStatus), 'EXPLICIT_NETWORK_STATUS');
  return value;
}
export function validateHostBudgetReceipt(receipt, manifest) {
  assert.equal(receipt?.schemaVersion, 1, 'HOST_BUDGET_RECEIPT_VERSION');
  assert.equal(receipt.runId, manifest.runId, 'HOST_BUDGET_RECEIPT_RUN');
  assert.equal(receipt.candidateZipSha256, SCOPE.candidateZipSha256, 'HOST_BUDGET_RECEIPT_CANDIDATE');
  assert.equal(receipt.candidateZipSha256, manifest.candidateZipSha256, 'HOST_BUDGET_RECEIPT_MANIFEST_CANDIDATE');
  assert.equal(receipt.scanSha256, SCOPE.scanSha256, 'HOST_BUDGET_RECEIPT_SCAN');
  assert.equal(receipt.scanSha256, manifest.scanSha256, 'HOST_BUDGET_RECEIPT_MANIFEST_SCAN');
  assert.equal(receipt.consumedBeforeLaunch, true, 'HOST_BUDGET_NOT_CONSUMED_BEFORE_LAUNCH');
  if (receipt.task !== undefined) assert.equal(receipt.task, SCOPE.task, 'HOST_BUDGET_RECEIPT_TASK');
  return receipt;
}
export function validateCandidateOcrPolicy(policy) {
  assert.equal(policy?.schemaVersion, 1, 'CANDIDATE_OCR_POLICY_VERSION');
  assert.equal(policy.scope, 'synthetic-ocr-only', 'CANDIDATE_OCR_SYNTHETIC_SCOPE');
  assert.equal(policy.productionReady, false, 'CANDIDATE_OCR_PRODUCTION_BOUNDARY');
  assert.deepEqual(Object.keys(policy).sort(), ['schemaVersion', 'scope', 'productionReady', 'allowedSourceSha256'].sort(), 'CANDIDATE_OCR_POLICY_SHAPE');
  assert.ok(Array.isArray(policy.allowedSourceSha256) && policy.allowedSourceSha256.length >= 1 && policy.allowedSourceSha256.length <= 100, 'CANDIDATE_OCR_ALLOWLIST');
  for (const value of policy.allowedSourceSha256) assert.match(value, SHA, 'CANDIDATE_OCR_SOURCE_SHA');
  assert.ok(policy.allowedSourceSha256.includes(SCOPE.scanSha256), 'SCAN_NOT_ADMITTED_BY_CANDIDATE');
  return { admitted: true, scanSha256: SCOPE.scanSha256, scope: policy.scope, allowlistCount: policy.allowedSourceSha256.length };
}
export function validateWorkspaceEntries(entries, ownedIds, afterProductionBoot) {
  assert.ok(Array.isArray(entries), 'WORKSPACE_ENTRY_SNAPSHOT');
  if (!afterProductionBoot) assert.equal(entries.length, 0, 'PREEXISTING_WORKSPACE_OR_CREATION_RESIDUE');
  for (const entry of entries) {
    assert.equal(entry.directory, true, 'WORKSPACE_ENTRY_NOT_PLAIN_DIRECTORY');
    assert.equal(entry.reparse, false, 'WORKSPACE_ENTRY_REPARSE');
    if (UUID.test(entry.name)) assert.ok(ownedIds.includes(entry.name), 'FOREIGN_WORKSPACE_APPEARED');
    else assert.ok(afterProductionBoot && PRODUCTION_RUNTIME_DIRECTORIES.includes(entry.name), 'UNKNOWN_WORKSPACE_ENTRY_OR_CREATION_RESIDUE');
  }
  return entries;
}
export function validateTokenProof(proof, pid, nonce) {
  assert.equal(proof?.nonce, nonce, 'TOKEN_NONCE');
  assert.equal(proof.targetPid, pid, 'ACTUAL_ELECTRON_PID');
  assert.equal(proof.identity?.toLowerCase(), SCOPE.identity.toLowerCase(), 'TOKEN_IDENTITY');
  assert.equal(proof.targetUserSid, proof.probeUserSid, 'TOKEN_PROBE_SAME_USER');
  assert.ok(typeof proof.targetUserSid === 'string' && proof.targetUserSid.startsWith('S-1-5-'), 'TOKEN_USER_SID');
  assert.ok(samePath(proof.userProfile, SCOPE.userProfile), 'TOKEN_PROFILE');
  assert.equal(proof.tokenElevation, false, 'TOKEN_NON_ELEVATED');
  assert.equal(proof.isInRoleAdministrator, false, 'ADMIN_ROLE_DISABLED');
  assert.equal(proof.tokenIntegrityRid, 8192, 'MEDIUM_INTEGRITY');
  assert.equal(proof.sessionId, SCOPE.sessionId, 'DESKTOP_SESSION1');
  assert.equal(proof.userInteractive, true, 'INTERACTIVE');
  return proof;
}
export function validateImported(group, response) {
  const expected = MATERIALS.filter(row => row.group === group);
  const docs = response?.imports?.documents;
  assert.equal(response?.ok, true, 'IMPORT_FAILED');
  assert.equal(response.cancelled, false, 'IMPORT_CANCELLED');
  assert.ok(Array.isArray(docs), 'IMPORT_DOCUMENTS');
  assert.equal(docs.length, expected.length, 'IMPORT_COUNT');
  assert.equal(new Set(docs.map(row => row.materialId)).size, docs.length, 'UNIQUE_MATERIAL_IDS');
  for (const spec of expected) {
    const matches = docs.filter(row => row.name === spec.name);
    assert.equal(matches.length, 1, 'EXACT_IMPORT_NAME_' + spec.name);
    const found = matches[0];
    assert.match(found.materialId ?? '', UUID, 'MATERIAL_ID');
    assert.equal(found.bytes, spec.bytes, 'IMPORTED_BYTES');
    assert.equal(found.sha256, spec.sha256, 'IMPORTED_SOURCE_SHA');
  }
  return docs.map(row => ({ materialId: row.materialId, name: row.name, bytes: row.bytes, sha256: row.sha256, extension: row.extension }));
}
export function validateBatchStart(workspaceId, imported, request, response) {
  assert.equal(request?.action, 'route-batch', 'PRODUCTION_BATCH_ACTION');
  assert.equal(request.workspaceId, workspaceId, 'BATCH_WORKSPACE');
  assert.equal(request.mode, 'auto', 'ONLY_PRODUCTION_AUTO_MODE');
  assert.equal(request.timeoutMs, 840000, 'UNCHANGED_PRODUCTION_TIMEOUT');
  assert.deepEqual([...request.materialIds].sort(), imported.map(row => row.materialId).sort(), 'EXACT_BATCH_MEMBERS');
  assert.equal(response?.ok, true, 'BATCH_START_FAILED');
  assert.equal(response.parsingBatch?.batchId, request.requestId, 'BATCH_REQUEST_ID');
  assert.equal(response.parsingBatch.workspaceId, workspaceId, 'BATCH_RESPONSE_WORKSPACE');
  return response.parsingBatch;
}
export const batchTerminal = batch => !!batch && ['completed', 'cancelled', 'failed'].includes(batch.state);
export function assessTerminal(group, workspaceId, imported, batch, routes) {
  assert.ok(batchTerminal(batch), 'BATCH_NOT_TERMINAL');
  assert.equal(batch.workspaceId, workspaceId, 'TERMINAL_WORKSPACE');
  assert.deepEqual(batch.items.map(row => row.materialId).sort(), imported.map(row => row.materialId).sort(), 'TERMINAL_MEMBERS');
  assert.ok(batch.items.every(row => !['running', 'queued'].includes(row.state)), 'NO_UNSETTLED_MEMBER');
  if (batch.state === 'failed') assert.ok(batch.errorCode, 'FAILED_BATCH_ERROR_REQUIRED');
  const knownIds = new Set(imported.map(row => row.materialId));
  for (const route of routes) {
    assert.equal(route.workspaceId, workspaceId, 'NO_FOREIGN_ROUTE_WORKSPACE');
    assert.ok(knownIds.has(route.materialId), 'NO_FOREIGN_ROUTE_MEMBER');
  }
  const rows = imported.map(material => {
    const item = batch.items.find(row => row.materialId === material.materialId);
    const route = item.route ?? routes.find(row => row.materialId === material.materialId);
    if (route) {
      assert.equal(route.workspaceId, workspaceId, 'ROUTE_WORKSPACE');
      assert.equal(route.materialId, material.materialId, 'ROUTE_ACTUAL_ITEM_MEMBER');
      assert.equal(route.status, item.state, 'ROUTE_ITEM_STATE_CONSISTENCY');
      assert.equal(route.mode, 'auto', 'ROUTE_AUTO');
      assert.match(route.routeJobId ?? '', UUID, 'REAL_ROUTE_JOB');
      assert.ok(Number.isSafeInteger(route.durationMs) && route.durationMs >= 0, 'REAL_ROUTE_DURATION');
    }
    const failureCodes = [...new Set([item.errorCode, route?.errorCode,
      ...(route?.attempts ?? []).filter(attempt => attempt.status === 'failed').map(attempt => attempt.errorCode)].filter(Boolean))];
    return { material, state: item.state, errorCode: item.errorCode ?? route?.errorCode ?? null, failureCodes, route: route ?? null };
  });
  const succeeded = rows.every(row => row.state === 'succeeded' && row.route?.status === 'succeeded');
  const scanned = rows.find(row => row.material.sha256 === SCOPE.scanSha256);
  const realScanJob = scanned?.route?.attempts?.some(attempt => attempt.engine === 'mineru' && attempt.status === 'succeeded' && UUID.test(attempt.jobId ?? ''));
  const completedSafely = batch.state === 'completed' && !batch.errorCode;
  const expectedItems = group === 'positive' ? succeeded && scanned?.route?.finalEngine === 'mineru' && realScanJob
    : rows.length === 1 && rows[0].state === 'failed' && rows[0].failureCodes.length > 0 &&
      rows[0].failureCodes.every(code => NEGATIVE_INPUT_ERROR_CODES.includes(code));
  const expectedShape = completedSafely && expectedItems;
  return { group, workspaceId, batchId: batch.batchId, batchState: batch.state, batchErrorCode: batch.errorCode ?? null,
    completedSafely, expectedShapeObserved: !!expectedShape,
    reviewRequired: true, notExpectedErrorCodes: [...(batch.errorCode ? [batch.errorCode] : []),
      ...(group === 'negative' ? rows.flatMap(row => row.failureCodes.filter(code => !NEGATIVE_INPUT_ERROR_CODES.includes(code))) : [])],
    verdict: group === 'positive' ? (expectedShape ? 'POSITIVE_IMPORT_PARSE_OBSERVED' : 'POSITIVE_PARSE_FAILED')
      : (expectedShape ? 'NEGATIVE_FAILURE_OBSERVED_REVIEW_REQUIRED' : 'NEGATIVE_UNEXPECTED_OR_INFRASTRUCTURE_OUTCOME'), rows };
}
export function markerRecord(manifest, workspaceId, imported) {
  const scan = imported.find(row => row.sha256 === SCOPE.scanSha256);
  assert.match(workspaceId, UUID, 'MARKER_WORKSPACE');
  assert.ok(scan && UUID.test(scan.materialId), 'MARKER_ACTUAL_SCAN_MEMBER');
  return { schemaVersion: 1, task: SCOPE.task, runId: manifest.runId, candidateZipSha256: SCOPE.candidateZipSha256,
    scanSha256: SCOPE.scanSha256, hostBudgetReceiptSha256: manifest.hostBudgetReceiptSha256,
    workspaceId, materialId: scan.materialId, imported, state: 'RESERVED_BEFORE_DOM_PARSE_CLICK', automaticRetryAllowed: false };
}
export function dialogAnswer(plan, options) {
  assert.ok(plan && plan.used !== true, 'UNARRANGED_OR_REPEATED_CHOOSER');
  const title = plan.kind === 'create' ? '选择发布父目录（将新建 02_Agent脱敏材料）' : '选择要安全导入的案件材料';
  assert.equal(options?.title, title, 'EXACT_CHOOSER_TITLE');
  const properties = plan.kind === 'create' ? ['openDirectory', 'dontAddToRecent'] : ['openFile', 'multiSelections', 'dontAddToRecent'];
  assert.deepEqual(options.properties, properties, 'EXACT_CHOOSER_PROPERTIES');
  return { arranged: true, nativeUiVerified: false, title, properties, answer: { canceled: false, filePaths: [...plan.paths] } };
}
export function safeObservation(row, clock) {
  const request = row.request ?? {}, reply = row.response ?? {};
  const pickRoute = route => route ? Object.fromEntries(['schemaVersion', 'policyVersion', 'workspaceId', 'materialId', 'routeJobId', 'completedAt', 'durationMs', 'mode', 'attempts', 'status', 'finalEngine', 'errorCode', 'failureStage', 'productionReady', 'sample', 'quality'].filter(key => route[key] !== undefined).map(key => [key, route[key]])) : null;
  const result = { utc: clock.utc, monotonicMs: clock.monotonicMs, ipcChannel: row.ipcChannel, channel: row.channel, action: request.action, origin: row.origin,
    request: Object.fromEntries(['protocolVersion', 'requestId', 'workspaceId', 'action', 'caseLabel', 'materialIds', 'mode', 'timeoutMs', 'batchId'].filter(key => request[key] !== undefined).map(key => [key, request[key]])),
    requestSha256: sha256(JSON.stringify(request)), responseSha256: sha256(JSON.stringify(reply)),
    response: { protocolVersion: reply.protocolVersion, requestId: reply.requestId, ok: reply.ok, cancelled: reply.cancelled, workspace: reply.workspace } };
  if (reply.error) result.response.error = { code: reply.error.code, message: reply.error.message };
  if (reply.imports) result.response.imports = { documents: (reply.imports.documents ?? []).map(doc => Object.fromEntries(['materialId', 'name', 'bytes', 'sha256', 'extension'].filter(key => doc[key] !== undefined).map(key => [key, doc[key]]))) };
  if (reply.parsingBatch) result.response.parsingBatch = { ...reply.parsingBatch, items: reply.parsingBatch.items.map(item => ({ ...item, ...(item.route ? { route: pickRoute(item.route) } : {}) })) };
  if (reply.routes) result.response.routes = reply.routes.map(pickRoute);
  if (reply.route) result.response.route = pickRoute(reply.route);
  if (row.error) result.thrown = true;
  return result;
}
export function scopeGates() {
  return { phase: 'import-parse-only', nativeChooserVerified: false, finalMaterialReviewCompleted: false, functionalAcceptance: false,
    offlineAcceptance: false, independentEnvironmentAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false, gExecuted: false, fullExecuted: false };
}
