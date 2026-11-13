import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SCOPE, IDENTITY, HELPERS, OWN_FILES, MATERIALS, validateRunManifest, validateTokenProof,
  validateImported, validateBatchStart, assessTerminal, markerRecord, dialogAnswer, safeObservation, cleanLaunchEnvironment, scopeGates, parseJsonDocument } from '../../tools/wb08/vm-full-batch/policy.mjs';
import { runImportParsePhase } from '../../tools/wb08/vm-full-batch/flow.mjs';

const policyUrl = new URL('../../tools/wb08/vm-full-batch/policy.mjs', import.meta.url);

test('VM full batch policy exists before any real launch', async () => {
  const policy = await import(policyUrl);
  assert.equal(policy.SCOPE.candidateZipSha256, 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a');
});

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
function manifest() {
  return { schemaVersion: 1, task: SCOPE.task, runId: id(90), sourceCommit: SCOPE.sourceCommit,
    candidateZipSha256: SCOPE.candidateZipSha256, softwareManifestSha256: SCOPE.softwareManifestSha256, scanSha256: SCOPE.scanSha256,
    attemptBudget: 1, phase: 'import-parse-only', inputs: MATERIALS.map(row => ({ ...row })),
    hostBudgetReceiptPath: 'C:\\proof\\host-budget.json', hostBudgetReceiptSha256: 'c'.repeat(64),
    deadlines: { startupMs: 1000, actionMs: 1000, positiveBatchMs: 10000, negativeBatchMs: 10000, shutdownMs: 1000 },
    driverFiles: Object.fromEntries(OWN_FILES.map(name => [name, 'a'.repeat(64)])),
    prerequisites: { selfcheck: { path: 'C:\\proof\\selfcheck.json', sha256: 'a'.repeat(64) },
      network: { path: 'C:\\proof\\network.json', sha256: 'b'.repeat(64), declaredStatus: 'NETWORK_UNVERIFIED' } } };
}
function imported(group) {
  return MATERIALS.filter(row => row.group === group).map((row, i) => ({ materialId: id(i + (group === 'positive' ? 1 : 21)), name: row.name, bytes: row.bytes, sha256: row.sha256, extension: row.name.slice(row.name.lastIndexOf('.')) }));
}
function route(doc, workspaceId, n) {
  return { schemaVersion: 1, policyVersion: 'pdf-route-v1', workspaceId, materialId: doc.materialId, routeJobId: id(200 + n),
    completedAt: '2026-11-13T01:00:00.000Z', durationMs: 234, mode: 'auto', status: 'succeeded',
    finalEngine: doc.sha256 === SCOPE.scanSha256 ? 'mineru' : 'markitdown', attempts: [{ engine: doc.sha256 === SCOPE.scanSha256 ? 'mineru' : 'markitdown', engineVersion: 'fixed', durationMs: 200, status: 'succeeded', jobId: id(300 + n) }], productionReady: false };
}
function batch(group, workspaceId, docs, state = 'completed') {
  return { batchId: id(group === 'positive' ? 31 : 32), workspaceId, state,
    items: docs.map((doc, i) => group === 'positive' ? { materialId: doc.materialId, state: 'succeeded', route: route(doc, workspaceId, i) }
      : { materialId: doc.materialId, state: 'failed', errorCode: 'INVALID_PDF', route: { ...route(doc, workspaceId, 40 + i), status: 'failed', finalEngine: null, errorCode: 'INVALID_PDF' } }) };
}
test('run manifest has exact seven inputs, caller-chosen observation deadlines and source pins', () => {
  assert.equal(validateRunManifest(manifest()).phase, 'import-parse-only');
  for (const mutate of [
    x => x.inputs.pop(), x => x.inputs.push(x.inputs[0]), x => x.inputs[5].sha256 = 'f'.repeat(64),
    x => x.inputs[0].bytes++, x => x.inputs[0].group = 'negative', x => delete x.deadlines.positiveBatchMs,
    x => x.attemptBudget = 2, x => x.candidateZipSha256 = 'f'.repeat(64), x => x.sourceCommit = 'old',
    x => x.driverFiles.extra = 'f'.repeat(64), x => delete x.prerequisites.network.declaredStatus,
  ]) {
    const value = manifest(); mutate(value); assert.throws(() => validateRunManifest(value));
  }
});
test('manifest refuses missing host-consumed budget receipt path or SHA', () => {
  for (const mutate of [x => delete x.hostBudgetReceiptPath, x => delete x.hostBudgetReceiptSha256,
    x => x.hostBudgetReceiptPath = 'relative.json', x => x.hostBudgetReceiptSha256 = 'bad']) {
    const value = manifest(); mutate(value); assert.throws(() => validateRunManifest(value));
  }
});
test('host receipt copy must bind this run, fixed candidate and scan, and already-consumed launch budget', async () => {
  const policy = await import(policyUrl);
  assert.equal(typeof policy.validateHostBudgetReceipt, 'function');
  const receipt = { schemaVersion: 1, runId: manifest().runId, candidateZipSha256: SCOPE.candidateZipSha256, scanSha256: SCOPE.scanSha256, consumedBeforeLaunch: true };
  assert.equal(policy.validateHostBudgetReceipt(receipt, manifest()), receipt);
  for (const change of [{ runId: id(999) }, { candidateZipSha256: 'f'.repeat(64) }, { scanSha256: 'f'.repeat(64) },
    { consumedBeforeLaunch: false }, { consumedBeforeLaunch: 'true' }, { schemaVersion: 2 }, { task: 'OTHER' }]) {
    assert.throws(() => policy.validateHostBudgetReceipt({ ...receipt, ...change }, manifest()));
  }
  assert.throws(() => policy.validateHostBudgetReceipt(receipt, { ...manifest(), candidateZipSha256: 'f'.repeat(64) }));
  assert.throws(() => policy.validateHostBudgetReceipt(receipt, { ...manifest(), scanSha256: 'f'.repeat(64) }));
});
test('scan admission is checked from the candidate policy without mutating it or widening synthetic scope', async () => {
  const policy = await import(policyUrl);
  assert.equal(typeof policy.validateCandidateOcrPolicy, 'function');
  const original = { schemaVersion: 1, scope: 'synthetic-ocr-only', productionReady: false,
    allowedSourceSha256: ['a31356d5a034ae732074a6e086319a4122213510d0e828f0631bd5995e0fb7b3',
      'cfd79f35299dab470e990ffb69e958ac75f3ce225a9650e82d214f43a26ea52c',
      '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828'] };
  const snapshot = JSON.stringify(original);
  assert.throws(() => policy.validateCandidateOcrPolicy(original), /SCAN_NOT_ADMITTED_BY_CANDIDATE/);
  assert.equal(JSON.stringify(original), snapshot);
  assert.equal(policy.validateCandidateOcrPolicy({ ...original, allowedSourceSha256: [SCOPE.scanSha256] }).admitted, true);
  assert.throws(() => policy.validateCandidateOcrPolicy({ ...original, scope: 'unrestricted', allowedSourceSha256: [SCOPE.scanSha256] }));
});
test('workspace freshness separates strict prelaunch from documented production recovery directories', async () => {
  const policy = await import(policyUrl);
  assert.equal(typeof policy.validateWorkspaceEntries, 'function');
  const dirs = ['.sidecar-runtime', '.mineru-runtime', '.mineru-diagnostics'].map(name => ({ name, directory: true, reparse: false }));
  assert.throws(() => policy.validateWorkspaceEntries(dirs, [], false));
  assert.equal(policy.validateWorkspaceEntries(dirs, [], true).length, 3);
  assert.equal(policy.validateWorkspaceEntries([...dirs, { name: id(50), directory: true, reparse: false }], [id(50)], true).length, 4);
  for (const entry of [{ name: '.v2-creation-pending', directory: true, reparse: false }, { name: 'unknown', directory: true, reparse: false },
    { name: id(99), directory: true, reparse: false }, { name: '.sidecar-runtime', directory: false, reparse: false },
    { name: '.sidecar-runtime', directory: true, reparse: true }]) {
    assert.throws(() => policy.validateWorkspaceEntries([entry], [id(50)], true));
  }
});
test('bound JSON accepts Windows PowerShell UTF8 BOM while its original bytes remain hashed', () => {
  const raw = Buffer.from('\uFEFF{"status":"NETWORK_UNVERIFIED"}', 'utf8');
  assert.equal(parseJsonDocument(raw).status, 'NETWORK_UNVERIFIED');
  assert.notEqual(createHash('sha256').update(raw).digest('hex'), createHash('sha256').update(raw.subarray(3)).digest('hex'));
});
test('same administrator account is allowed only with actual non-elevated medium session1 token', () => {
  const value = { nonce: id(77), targetPid: 123, identity: SCOPE.identity, targetUserSid: 'S-1-5-21-1', probeUserSid: 'S-1-5-21-1',
    userProfile: SCOPE.userProfile, tokenElevation: false, isInRoleAdministrator: false, tokenIntegrityRid: 8192, sessionId: 1, userInteractive: true, administratorMember: true };
  assert.equal(validateTokenProof(value, 123, id(77)), value);
  for (const [key, bad] of Object.entries({ nonce: id(78), targetPid: 124, identity: 'other', tokenElevation: true, isInRoleAdministrator: true,
    tokenIntegrityRid: 12288, sessionId: 2, userInteractive: false, probeUserSid: 'S-1-5-21-2' })) assert.throws(() => validateTokenProof({ ...value, [key]: bad }, 123, id(77)));
});
test('imports bind actual material IDs to exact source bytes and never import reviewer truth', () => {
  const docs = imported('positive'); assert.equal(validateImported('positive', { ok: true, cancelled: false, imports: { documents: docs } }).length, 6);
  for (const mutate of [x => x.pop(), x => x[0].materialId = x[1].materialId, x => x[0].sha256 = 'c'.repeat(64), x => x[0].name = 'expected-results.json']) {
    const wrong = structuredClone(docs); mutate(wrong); assert.throws(() => validateImported('positive', { ok: true, cancelled: false, imports: { documents: wrong } }));
  }
});
test('only production auto batch request with unchanged timeout and exact membership is accepted', () => {
  const docs = imported('positive'), b = batch('positive', id(50), docs);
  const request = { action: 'route-batch', requestId: b.batchId, workspaceId: id(50), materialIds: docs.map(row => row.materialId), mode: 'auto', timeoutMs: 840000 };
  assert.equal(validateBatchStart(id(50), docs, request, { ok: true, parsingBatch: b }), b);
  for (const change of [{ mode: 'force-mineru' }, { timeoutMs: 999999 }, { materialIds: [docs[0].materialId] }, { action: 'route-material' }, { workspaceId: id(51) }]) {
    assert.throws(() => validateBatchStart(id(50), docs, { ...request, ...change }, { ok: true, parsingBatch: b }));
  }
});
test('completed batch is not six successes; real route/job durations are retained', () => {
  const docs = imported('positive'), b = batch('positive', id(50), docs);
  assert.equal(assessTerminal('positive', id(50), docs, b, b.items.map(row => row.route)).expectedShapeObserved, true);
  b.items[0] = { materialId: docs[0].materialId, state: 'failed', errorCode: 'INTERNAL_ERROR' };
  assert.equal(assessTerminal('positive', id(50), docs, b, []).expectedShapeObserved, false);
  b.items[0].state = 'running'; assert.throws(() => assessTerminal('positive', id(50), docs, b, []));
});
test('batch-level cleanup failure or cancellation cannot be hidden by terminal items', () => {
  for (const group of ['positive', 'negative']) {
    const docs = imported(group), b = batch(group, id(50), docs);
    for (const change of [{ state: 'failed', errorCode: 'ISOLATION_REQUIRED' }, { state: 'cancelled' },
      { state: 'completed', errorCode: 'ISOLATION_REQUIRED' }]) {
      const outcome = assessTerminal(group, id(50), docs, { ...b, ...change }, b.items.map(row => row.route));
      assert.equal(outcome.expectedShapeObserved, false, group + ':' + change.state);
    }
  }
});
test('foreign routes or invented successful OCR without an actual MinerU job are rejected', () => {
  const docs = imported('positive'), b = batch('positive', id(50), docs);
  assert.throws(() => assessTerminal('positive', id(50), docs, b, [{ ...b.items[0].route, workspaceId: id(99) }]));
  b.items[5].route.attempts[0].jobId = null;
  assert.equal(assessTerminal('positive', id(50), docs, b, b.items.map(row => row.route)).expectedShapeObserved, false);
});
test('a terminal item cannot borrow another material route or disagree with its route status', () => {
  const docs = imported('positive');
  const wrongMember = batch('positive', id(50), docs); wrongMember.items[0].route.materialId = id(888);
  assert.throws(() => assessTerminal('positive', id(50), docs, wrongMember, []));
  const wrongState = batch('positive', id(50), docs); wrongState.items[0].route.status = 'failed';
  assert.throws(() => assessTerminal('positive', id(50), docs, wrongState, []));
});
test('initial visible but busy workspace input is not ready until its status request settles', async () => {
  const policy = await import(policyUrl);
  assert.equal(typeof policy.usableControl, 'function');
  const input = { disabled: true, hidden: false, getClientRects: () => [1] };
  assert.equal(policy.usableControl(input), false);
  input.disabled = false; assert.equal(policy.usableControl(input), true);
  assert.equal(policy.usableControl(null), false);
});
test('damaged negative is distinct and infrastructure failure cannot be called damaged-input refusal', () => {
  const docs = imported('negative'), b = batch('negative', id(51), docs);
  const out = assessTerminal('negative', id(51), docs, b, b.items.map(row => row.route));
  assert.equal(out.reviewRequired, true); assert.match(out.verdict, /REVIEW_REQUIRED/);
  b.items[0].errorCode = 'ISOLATION_REQUIRED';
  assert.equal(assessTerminal('negative', id(51), docs, b, []).expectedShapeObserved, false);
});
test('only real production INVALID_PDF is an expected corrupt-PDF refusal, never infrastructure or invented enum errors', () => {
  const contract = readFileSync(new URL('../../desktop/shared/ipc-contract.ts', import.meta.url), 'utf8');
  assert.match(contract, /INVALID_PDF:\s*'PDF 文件无效或已损坏。'/u);
  for (const code of ['MARKITDOWN_RUNTIME_INTEGRITY', 'PROTOCOL_ERROR', 'MEMORY_LIMIT', 'RESOURCE_LIMIT', 'FORBIDDEN',
    'RUNTIME_INTEGRITY', 'ISOLATION_REQUIRED', 'MODEL_LOAD_FAILED', 'TRANSPORT_ERROR', 'TIMEOUT', 'INVALID_RESPONSE', 'INTERNAL_ERROR',
    'PDF_ENCRYPTED', 'DOCUMENT_LIMIT_EXCEEDED', 'PARSE_FAILED', 'UNKNOWN_NEW_ERROR']) {
    const docs = imported('negative'), b = batch('negative', id(51), docs);
    b.items[0].errorCode = code; b.items[0].route.errorCode = code;
    const outcome = assessTerminal('negative', id(51), docs, b, b.items.map(row => row.route));
    assert.equal(outcome.expectedShapeObserved, false, code);
  }
  const docs = imported('negative'), mixed = batch('negative', id(51), docs);
  mixed.items[0].route.attempts[0] = { ...mixed.items[0].route.attempts[0], status: 'failed', errorCode: 'MARKITDOWN_RUNTIME_INTEGRITY' };
  assert.equal(assessTerminal('negative', id(51), docs, mixed, mixed.items.map(row => row.route)).expectedShapeObserved, false);
});
test('marker needs actual imported scan ID and binds immutable candidate/run', () => {
  const value = markerRecord(manifest(), id(50), imported('positive'));
  assert.equal(value.materialId, imported('positive')[5].materialId);
  assert.equal(value.candidateZipSha256, SCOPE.candidateZipSha256); assert.equal(value.automaticRetryAllowed, false);
  assert.throws(() => markerRecord(manifest(), id(50), imported('negative')));
});
test('one chooser rule is exact, explicit arranged evidence and never native UI proof', () => {
  const plan = { kind: 'create', paths: [SCOPE.groups.positive.publishParent] };
  const options = { title: '选择发布父目录（将新建 02_Agent脱敏材料）', properties: ['openDirectory', 'dontAddToRecent'] };
  assert.equal(dialogAnswer(plan, options).nativeUiVerified, false);
  assert.throws(() => dialogAnswer({ ...plan, used: true }, options));
  assert.throws(() => dialogAnswer(plan, { ...options, title: 'other' }));
  assert.throws(() => dialogAnswer(null, options));
});
test('safe observation strips unneeded body/capability fields without changing original response', () => {
  const raw = { ipcChannel: 'case-redactor:workspace:v1', channel: 'caseWorkspace', request: { action: 'status', requestId: id(1), grantId: 'ACTIVE-CAPABILITY' },
    response: { requestId: id(1), ok: true, secret: 'DO-NOT-PERSIST', material: { paragraphs: ['UNRELATED-BODY'] } } };
  const text = JSON.stringify(safeObservation(raw, { utc: 'now', monotonicMs: 0 }));
  assert.ok(!text.includes('ACTIVE-CAPABILITY') && !text.includes('DO-NOT-PERSIST') && !text.includes('UNRELATED-BODY'));
  assert.equal(raw.response.secret, 'DO-NOT-PERSIST');
});
test('launch cleanup removes Node mode and development renderer; all acceptance gates stay false', () => {
  assert.deepEqual(cleanLaunchEnvironment({ ELECTRON_RUN_AS_NODE: '1', electron_renderer_url: 'dev', T011_SMOKE: '1', KEEP: 'yes' }), { KEEP: 'yes' });
  for (const [key, value] of Object.entries(scopeGates())) if (typeof value === 'boolean') assert.equal(value, false, key);
});
test('reviewed helpers remain pinned to 5c and no VM dependency install is required', () => {
  for (const [path, pin] of Object.entries(HELPERS)) {
    const bytes = readFileSync(new URL(path, policyUrl));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pin);
  }
  const pkg = JSON.parse(readFileSync(new URL('../../tools/wb08/vm-full-batch/package.json', import.meta.url)));
  assert.deepEqual(pkg.wb08CandidateIdentity, IDENTITY); assert.equal(pkg.main, './main.mjs');
});
function fakePort(failPositive = false) {
  const calls = [], ids = { positive: id(50), negative: id(51) };
  return { calls, assertFresh: async g => calls.push('fresh:' + g), create: async g => { calls.push('create:' + g); return { ok: true, workspace: { workspaceId: ids[g], caseLabel: SCOPE.groups[g].label } }; },
    import: async g => { calls.push('import:' + g); return { ok: true, cancelled: false, workspace: { workspaceId: ids[g] }, imports: { documents: imported(g) } }; },
    reserve: async g => calls.push('reserve:' + g),
    start: async (g, workspaceId, docs) => { calls.push('start:' + g); const b = batch(g, workspaceId, docs); return { request: { action: 'route-batch', requestId: b.batchId, workspaceId, mode: 'auto', timeoutMs: 840000, materialIds: docs.map(d => d.materialId) }, response: { ok: true, parsingBatch: b } }; },
    observe: async (g, b) => { calls.push('observe:' + g); const clone = structuredClone(b); if (g === 'positive' && failPositive) clone.items[0] = { materialId: clone.items[0].materialId, state: 'failed', errorCode: 'INTERNAL_ERROR', route: { ...clone.items[0].route, status: 'failed', finalEngine: null, errorCode: 'INTERNAL_ERROR' } }; return clone; },
    readRoutes: async g => { const routes = batch(g, ids[g], imported(g)).items.map(row => row.route); if (g === 'positive' && failPositive) routes[0] = { ...routes[0], status: 'failed', finalEngine: null, errorCode: 'INTERNAL_ERROR' }; return routes; },
    capture: async (g, stage) => calls.push('capture:' + g + ':' + stage), record: async g => calls.push('record:' + g.group) };
}
test('mock flow reserves before one start per case and runs damaged negative separately', async () => {
  const port = fakePort(); const result = await runImportParsePhase(manifest(), port);
  assert.equal(result.outcomes.length, 2);
  for (const group of ['positive', 'negative']) {
    assert.ok(port.calls.indexOf('reserve:' + group) < port.calls.indexOf('start:' + group));
    assert.equal(port.calls.filter(value => value === 'start:' + group).length, 1);
  }
  assert.equal(result.status, 'IMPORT_PARSE_OBSERVED_REVIEW_REQUIRED');
});
test('failed positive stops dependent actions without retry, new case or negative execution', async () => {
  const port = fakePort(true); await assert.rejects(runImportParsePhase(manifest(), port), /PHASE_STOPPED/);
  assert.equal(port.calls.filter(value => value.startsWith('start:')).length, 1);
  assert.ok(!port.calls.some(value => value.endsWith(':negative')));
});
test('import response from a different active case stops before reserving or starting any parse', async () => {
  const port = fakePort();
  port.import = async group => ({ ok: true, cancelled: false, workspace: { workspaceId: id(99) }, imports: { documents: imported(group) } });
  await assert.rejects(runImportParsePhase(manifest(), port), /IMPORT_WORKSPACE/);
  assert.ok(!port.calls.some(value => value.startsWith('start:') || value.startsWith('reserve:')));
});
test('an existing once reservation stops before any DOM parse click and is never rolled back', async () => {
  const port = fakePort();
  port.reserve = async () => { throw Object.assign(new Error('EXISTING_ONCE_MARKER'), { code: 'EEXIST' }); };
  await assert.rejects(runImportParsePhase(manifest(), port), /EXISTING_ONCE_MARKER/);
  assert.ok(!port.calls.some(value => value.startsWith('start:')));
});
test('production entry is independent from old automatic runner and uses normal lifecycle only', () => {
  const source = readFileSync(new URL('../../tools/wb08/vm-full-batch/main.mjs', import.meta.url), 'utf8');
  assert.ok(!source.includes('app.exit(') && !source.includes('process.exit('));
  assert.ok(!source.includes("action: 'route-material'") && !source.includes("import('../../portable/journey/main.mjs')"));
  assert.ok(source.includes("open(path, 'wx')") && source.includes('await file.sync()'));
  assert.ok(source.includes('item.close()') && source.includes('process.once(\'exit\''));
  const script = readFileSync(new URL('../../tools/wb08/vm-full-batch/token-proof.ps1', import.meta.url), 'utf8');
  assert.ok(script.includes('[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)'), 'Chinese token metadata must be UTF8 under Windows PowerShell');
  assert.ok(!/SendInput|UIAutomation|SetCursorPos|PrintWindow/u.test(script));
});
