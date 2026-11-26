import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { observePublication } from '../../artifacts/WB-08/c01-b07-guest-v10-result-20261126/automation/publish-status.mjs';
import { g3TtlMs, verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';

const archive = new URL('../../artifacts/WB-08/c01-b07-guest-v10-result-20261126/', import.meta.url);
const bytes = file => readFileSync(new URL(file, archive));
const receipt = file => JSON.parse(bytes(file));
const pin = data => ({ bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });
const zip = { bytes: 553912983, sha256: '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30' };
const root = 'C:\\WB08B07v10';

test('v10 gives both plans, signal waits and publication observers the full 900 seconds', () => {
  const driver = bytes('automation/ui-driver.mjs').toString();
  assert.match(driver, /const uiStepMs = 900_000;/u);
  assert.doesNotMatch(driver, /\b(?:60_000|180_000|270_000|840_000|1_200_000)\b/u);
  assert.match(driver, /function waitFor\(fn,code,timeout=uiStepMs\)/u);
  assert.match(driver, /const timeoutMs = uiStepMs;[\s\S]*?q\(\{emptyWorkspace, timeoutMs\}\)/u);
  assert.match(driver, /'检查发布计划'\),'true','UI_PLAN_SETTLE'/u);
  assert.match(driver, /plan\('V1'\).*?publish\(null,'UI_V1_PUBLISH_TIMEOUT'\)/u);
  assert.match(driver, /plan\('V2'\).*?'G3_ARM_TIMEOUT',uiStepMs/u);
  assert.match(driver, /'PUBLISH_V2'\);await publish\(v1,'UI_V2_PUBLISH_TIMEOUT'\)/u);
  assert.match(driver, /const timeout = uiStepMs;[\s\S]*?observePublication[\s\S]*?actionMs: timeout/u);
  assert.match(driver, /hasPublishedV1\(run\),'UI_V1_BINDING',uiStepMs/u);
  assert.equal(g3TtlMs, 840_000);
});

test('a publication notification after 840 seconds can settle either one-click UI observation', async () => {
  for (const release of ['v1', 'v2']) {
    let observer, timer, version;
    let clicks = 0;
    const observe = runInNewContext('(' + observePublication.toString() + ')', {
      MutationObserver: class {
        constructor(check) { observer = check; }
        observe() {}
        disconnect() { observer = undefined; }
      },
      setTimeout: (callback, ms) => { timer = { callback, ms }; return 1; },
      clearTimeout: () => { timer = undefined; },
    });
    const observed = observe({}, { click() { clicks++; } }, () => version, 900_000);
    assert.equal(timer.ms, 900_000);
    const elapsed = 899_999;
    if (elapsed >= timer.ms) timer.callback();
    version = release;
    observer();
    assert.equal(await observed, release);
    assert.equal(timer, undefined);
    assert.equal(clicks, 1);
  }
});

test('one ordinary v10 task used the bound candidate, fresh fixture and deployed automation bytes', () => {
  const preflight = receipt('preflight.json');
  for (const phase of ['bridge.json','bridge-before-deploy.json','bridge-before-auto.json']) {
    assert.equal(receipt(phase).state, 'READY');
  }
  assert.deepEqual([preflight.machine, preflight.root, preflight.rootExists, preflight.candidateProcessCount],
    ['DESKTOP-NTBK127', root, false, 0]);
  assert.ok(preflight.cFreeBytes > 0);
  assert.deepEqual(preflight.network, [{ Name: 'Ethernet0', Status: 'Disconnected' }]);
  const ordinary = receipt('ordinary-result.json');
  assert.deepEqual([ordinary.account, ordinary.session, ordinary.integrityRid, ordinary.elevated, ordinary.formalStarts],
    ['DESKTOP-NTBK127\\小李', 1, 8192, false, 1]);
  assert.deepEqual(ordinary.zip, zip);
  assert.equal(ordinary.electronVersion, '44.1.1');
  assert.deepEqual([ordinary.fixture.encoding, ordinary.fixture.bom, ordinary.fixture.importCount, ordinary.fixtureValidator.status],
    ['UTF-8', false, 2, 'PASS']);
  const deployment = receipt('deployment.json');
  assert.equal(deployment.root, root);
  const deployed = name => deployment.pins.find(row => row.name === name);
  for (const name of ['auto.ps1','ui-driver.mjs','ui-controls.mjs','publish-status.mjs','main-inspector.mjs']) {
    assert.deepEqual(deployed(name), { name, ...pin(bytes('automation/'+name)) });
  }
  for (const file of ['run.mjs','evidence.mjs','renderer.mjs']) {
    const name = 'tools/wb08/b07-probe/'+file;
    assert.deepEqual(deployed(name), { name, ...pin(execFileSync('git', ['show','94044ba5:'+name])) });
  }
  const pdf = ordinary.fixture.files.find(row => row.name === 'synthetic-small-scan.pdf');
  assert.deepEqual(pdf, { name: 'synthetic-small-scan.pdf', bytes: 46383,
    sha256: '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828' });
  const main = receipt('interim-readback.json').main;
  assert.equal(main.length, 1);
  assert.equal(main[0].productName, '法律文书脱敏助手');
  assert.equal(main[0].session, 1);
  for (const flag of ['packageArgument','profileArgument','inspectorArgument','pipeArgument']) assert.equal(main[0][flag], true);
});

test('v10 raw files match the collection and independent guest readback, with zero fixture or body hits', () => {
  const collection = receipt('collection.json');
  const manifest = receipt('evidence-manifest.json');
  const final = receipt('final-readback.json');
  assert.equal(collection.privacy, 'ZERO_FIXTURE_SECRET_BODY_LEAKAGE');
  assert.equal(manifest.privacy, collection.privacy);
  assert.deepEqual(final.rawReceipts.map(row => row.name), ['result.json','stderr.log','exit-code.txt']);
  assert.deepEqual(collection.files.map(row => row.name), [
    'result.json','stderr.log','exit-code.txt','ordinary-result.json','ui-driver-result.json','ui-progress.json',
  ]);
  for (const { name, bytes: size, sha256, fixtureHits } of collection.files) {
    const data = bytes(name);
    const host = pin(data);
    assert.equal(fixtureHits, 0);
    assert.deepEqual(host, { bytes: size, sha256 });
    assert.deepEqual(manifest.files.find(row => row.name === name), { name, host, guest: host, match: true, fixtureHits });
    assert.doesNotMatch(data.toString(), /"grantId"|"paragraphs"|"material"\s*:|case\.v10\.[a-f0-9]+@example\.test|【合成复核邮箱\d+】/u);
  }
  for (const { name, ...guest } of final.rawReceipts) assert.deepEqual(pin(bytes(name)),guest);
});

test('the two guest routes each have one attempt bound to the imported bytes', () => {
  const route = receipt('route-provenance.json');
  const inputs = receipt('ordinary-result.json').fixture.files;
  assert.equal(route.workspaceCount, 1);
  const engines = { 'single.txt': ['markitdown','0.1.7'], 'synthetic-small-scan.pdf': ['mineru','paddleocr-3.7.0'] };
  assert.deepEqual(route.records.map(row => row.name).sort(), Object.keys(engines));
  for (const row of route.records) {
    const [engine, version] = engines[row.name];
    assert.equal(row.sourceSha256, inputs.find(file => file.name === row.name).sha256);
    assert.equal(row.status, 'succeeded');
    assert.equal(row.finalEngine, engine);
    assert.equal(row.attempts.length, 1);
    const [attempt] = row.attempts;
    assert.deepEqual([attempt.status, attempt.engine, attempt.engineVersion], ['succeeded', engine, version]);
    assert.ok(attempt.durationMs > 0);
  }
});

test('v10 published both plans and recorded four distinct grants in the single run', async () => {
  const probe = receipt('result.json');
  assert.deepEqual([probe.status, probe.appExit, bytes('exit-code.txt').toString()], ['VERIFIED', 'CLOSED', '0\n']);
  assert.equal(await verifyEvidence(probe.evidence), true);
  const steps = probe.evidence.steps;
  assert.equal(steps.d1.code, 'PATH_REVOKED');
  assert.equal(steps.d2.code, 'PATH_REVOKED');
  assert.ok(steps.d2.sent.monoMs - steps.g2.received.monoMs >= 302_000);
  assert.equal(steps.d3.code, 'PUBLICATION_CHANGED');
  assert.ok(steps.d3.received.monoMs - steps.g3.sent.monoMs < g3TtlMs);
  assert.equal(new Set(['g1','g2','g3','g4'].map(key => steps[key].grantSha256)).size, 4);
  assert.equal(steps.g4.releaseId, steps.v2.releaseId);
  assert.notEqual(steps.v1.releaseId, steps.v2.releaseId);
  assert.notEqual(steps.p3.documentSha256, steps.p4.documentSha256);
  assert.deepEqual([steps.p4.ok, steps.cleanup.ok, steps.cleanup.grantSha256], [true, true, steps.g4.grantSha256]);
  const disk = receipt('publication-at-stop.json');
  assert.deepEqual(disk.versions, { exists: true, fileCount: 0, directoryCount: 2 });
  assert.deepEqual(disk.successors, { exists: true, fileCount: 2, directoryCount: 0 });
  assert.deepEqual(disk.signals, { v1: true, v2Plan: true });
  const driver = receipt('ui-driver-result.json');
  assert.equal(driver.status, 'OBSERVED');
  assert.deepEqual(driver.stages.map(stage => stage.name), [
    'WAIT_INSPECTOR','CREATE_WORKSPACE','IMPORT_TWO_FILES','REAL_PARSE','RECOGNITION','REVIEW_V1','PREVIEW_V1',
    'PLAN_V1_CLICKED','PUBLISH_V1','V1_STATUS_OBSERVED','V1_READY','A1_A2_NATURAL_WAIT','REVIEW_V2',
    'PLAN_V2_CLICKED','G3_ARM','PUBLISH_V2','V2_READY','WAIT_PROBE_CLOSE','DONE',
  ]);
});

test('v10 protects 49 cases, seven releases, the original ZIP, earlier runs, three archives and scheduled tasks', () => {
  const comparison = receipt('protection-comparison.json');
  assert.deepEqual(receipt('host-before.json'), receipt('host-after.json'));
  const before = receipt('guest-before.json');
  const after = receipt('guest-after.json');
  assert.deepEqual(before.protection, after.protection);
  assert.deepEqual(before.protection.zip, zip);
  assert.deepEqual([before.protection.cases, before.protection.releases], [49,7]);
  assert.ok(before.protection.oldStation.root.path.endsWith('\\c03-c01-guest-s1-20261125'));
  for (let version=2; version<=9; version++) {
    const key='v'+version+'Handoff';
    assert.deepEqual(before[key], after[key]);
    assert.ok(before[key].fileCount > 0 && before[key].linkCount === 0);
    assert.ok(comparison.guestFields.includes(key));
  }
  const archives = receipt('named-archives-before.json');
  assert.deepEqual(archives, receipt('named-archives-after.json'));
  for (const name of ['WB08独立验收-R4-20261113','WB08独立验收-20261113','PaddleManual-20261115']) {
    const record = archives.archives.find(row => row.path === 'C:\\'+name);
    assert.ok(record.exists && record.sddl && record.tree.fileCount > 0 && record.tree.linkCount === 0);
  }
  for (const key of ['host','guest','namedArchives','historicalTasks']) assert.equal(comparison[key],'MATCH');
  assert.deepEqual(comparison.guestDifferences, []);
  const final = receipt('final-readback.json');
  assert.deepEqual(receipt('task-definitions-before.json').historicalTaskDefinitions, final.historicalTaskDefinitions);
  assert.deepEqual(final.preExistingTasks, before.historicalTasks);
  assert.ok(final.preExistingTasks.length === 19 && final.preExistingTasks.every(row => row.state === 'Ready'));
  assert.deepEqual([receipt('cleanup.json').remaining, final.remaining, final.transportScratch.remaining], [false,false,false]);
  assert.deepEqual([final.candidateProcessCount, final.uiControllerProcessCount, final.ordinaryWrapperProcessCount,
    final.candidatePinsVerified], [0,0,0,15]);
});

test('v10 verdict requires archived bytes, independent verifier, ordinary exit and cleanup', () => {
  const result = receipt('result.json');
  const verification = receipt('verify-evidence-result.json');
  const manifest = receipt('evidence-manifest.json');
  const ordinary = receipt('ordinary-result.json');
  const driver = receipt('ui-driver-result.json');
  assert.equal(verification.resultSha256, pin(bytes('result.json')).sha256);
  const frozenVerifier = execFileSync('git', ['show', '94044ba5:tools/wb08/b07-probe/evidence.mjs']);
  assert.equal(verification.evidenceMjsSha256, pin(frozenVerifier).sha256);
  assert.deepEqual([verification.input, verification.evidencePresent, verification.verifyEvidence, verification.status],
    ['result.evidence', true, true, 'PASS']);
  assert.equal(verification.probeStatus, result.status);
  assert.equal(verification.appExit, result.appExit);
  assert.deepEqual(driver.stages, receipt('ui-progress.json').stages);
  assert.equal(bytes('exit-code.txt').toString().trim(), String(ordinary.probeExitCode));
  assert.equal(verification.exitCode, ordinary.probeExitCode);
  const verified = ordinary.probeExitCode === 0 && ordinary.driverExitCode === 0 && result.status === 'VERIFIED' &&
    result.appExit === 'CLOSED' && driver.status === 'OBSERVED' && verification.status === 'PASS' &&
    manifest.protection && manifest.cleaned && manifest.privacy === 'ZERO_FIXTURE_SECRET_BODY_LEAKAGE';
  assert.equal(manifest.guestB07, verified ? 'VERIFIED' : 'BACKEND_UNVERIFIED');
});
