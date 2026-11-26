import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { g3TtlMs, ttlMs, verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';

const archive = new URL('../../artifacts/WB-08/c01-b07-guest-v7-result-20261126/', import.meta.url);
const probe = new URL('../../tools/wb08/b07-probe/', import.meta.url);
const bytes = name => readFile(new URL(name, archive));
const json = async name => JSON.parse(await bytes(name));
const sha = data => createHash('sha256').update(data).digest('hex');
const network = [{ Name: 'Ethernet0', Status: 'Disconnected' }];

test('v7 preserves exact guest receipt bytes and zero secret/fixture/body leakage', async () => {
  const manifest = await json('evidence-manifest.json');
  assert.equal(manifest.root, 'C:\\WB08B07v7');
  assert.equal(manifest.zipAccess, 'READ_ONLY');
  assert.equal(manifest.privacy, 'ZERO_FIXTURE_SECRET_BODY_LEAKAGE');
  assert.equal(await readFile(new URL('.gitattributes', archive), 'utf8'), '* -text whitespace=blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol\n');
  for (const row of manifest.files) {
    const raw = await bytes(row.name);
    assert.deepEqual(row.guest, row.host);
    assert.deepEqual(row.host, { bytes: raw.length, sha256: sha(raw) });
    assert.equal(row.fixtureHits, 0);
    assert.equal(row.match, true);
    assert.doesNotMatch(raw.toString(), /"grantId"|"paragraphs"|"material"\s*:|case\.v7\.[a-f0-9]+@example\.test|【合成复核邮箱\d+】/u);
  }
  assert.deepEqual(manifest.files.slice(0, 3).map(row => row.name), ['result.json', 'stderr.log', 'exit-code.txt']);
  assert.equal((await bytes('exit-code.txt')).toString(), '1\n');
  assert.equal(manifest.guestB07, 'BACKEND_UNVERIFIED');
});

test('v7 failed guest result remains BACKEND_UNVERIFIED under a genuinely independent strict Node verifier', async () => {
  const result = await json('result.json');
  const independent = await json('verify-evidence-result.json');
  assert.equal(result.status, 'UNVERIFIED');
  assert.equal(result.code, 'OPERATOR_NOT_READY');
  assert.equal(result.evidence, undefined);
  assert.equal(result.appExit, 'CLOSED');
  assert.equal(result.candidate.productCommit, '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32');
  assert.equal(result.candidate.zipSha256, '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30');
  assert.equal(independent.status, 'FAIL');
  assert.equal(independent.input, 'result.evidence');
  assert.equal(independent.evidencePresent, false);
  assert.equal(independent.verifyEvidence, undefined);
  assert.equal(independent.code, 'EVIDENCE_SHAPE');
  assert.equal(independent.probeStatus, 'UNVERIFIED');
  assert.ok(Number.isSafeInteger(independent.processId) && independent.processId > 0);
  assert.match(independent.runtime, /^v\d+\./u);
  assert.equal(independent.appExit, 'CLOSED');
  assert.equal(independent.exitCode, 1);
  assert.equal(independent.resultSha256, sha(await bytes('result.json')));
  assert.equal(independent.evidenceMjsSha256,
    sha((await readFile(new URL('evidence.mjs', probe), 'utf8')).replaceAll('\r\n', '\n')));
  // URL handles spaces and non-ASCII workspace names in the genuinely separate process.
  const independentScript = `import {readFileSync} from 'node:fs';import {verifyEvidence} from ${JSON.stringify(new URL('evidence.mjs', probe).href)};try{await verifyEvidence(JSON.parse(readFileSync(new URL(${JSON.stringify(new URL('result.json', archive).href)}),'utf8')).evidence);throw Error('FALSE_POSITIVE');}catch(e){if(e.message!=='EVIDENCE_SHAPE')throw e;console.log('REJECTED:EVIDENCE_SHAPE');}`;
  assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', independentScript], { encoding: 'utf8' }).trim(), 'REJECTED:EVIDENCE_SHAPE');
  await assert.rejects(verifyEvidence(result.evidence), { message: 'EVIDENCE_SHAPE' });
});

test('v7 never promotes pre-V1 UI progress or deployed 840s settings into missing A1/A2/A3/G4 evidence', async () => {
  assert.equal(ttlMs, 300_000);
  assert.equal(g3TtlMs, 840_000);
  const result = await json('result.json');
  assert.equal(result.evidence, undefined);
  assert.equal(result.progress, undefined);
  const driver = await json('ui-recovery-result.json');
  assert.equal(driver.status, 'UNVERIFIED');
  assert.equal(driver.code, 'UI_V1_BINDING');
  const stages = driver.stages.map(row => row.name);
  for (const stage of ['REAL_PARSE', 'RECOGNITION', 'REVIEW_V1', 'PREVIEW_V1', 'PUBLISH_V1']) assert.ok(stages.includes(stage));
  for (const stage of ['A1_A2_NATURAL_WAIT', 'REVIEW_V2', 'G3_ARM', 'PUBLISH_V2', 'DONE']) assert.ok(!stages.includes(stage));
  assert.equal(stages.at(-1), 'UI_DRIVER_STOPPED');
  await assert.rejects(verifyEvidence(result.evidence), { message: 'EVIDENCE_SHAPE' });
});

test('v7 automatically drives only unchanged packaged UI in the ordinary guest session', async () => {
  const manifest = await json('evidence-manifest.json');
  const { execution: e, automation: a, deployment } = manifest;
  assert.equal(e.machine, 'DESKTOP-NTBK127');
  assert.equal(e.account, 'DESKTOP-NTBK127\\小李');
  assert.equal(e.session, 1);
  assert.equal(e.elevated, false);
  assert.equal(e.integrityRid, 8192);
  assert.equal(e.formalStarts, 1);
  // The original controller's real pre-UI failure is preserved, not rewritten as a success.
  assert.equal(e.driverExitCode, 1);
  assert.equal(e.probeExitCode, 1);
  assert.equal(e.electronVersion, '44.1.1');
  assert.equal(e.fixture.bom, false);
  assert.equal(e.fixture.importCount, 2);
  const pdf = e.fixture.files.find(f => f.name === 'synthetic-small-scan.pdf');
  assert.equal(pdf.bytes, 46383);
  assert.equal(pdf.sha256, '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828');
  assert.equal(a.boundary, 'DOM_CLICKS_DIALOG_PATHS_CONFIRM_ONLY');
  assert.equal(a.manualClicksRequired, false);
  for (const key of ['productEdits', 'ipcOverrides', 'grantOverrides', 'clockOverrides']) assert.equal(a[key], 0);
  assert.equal(a.verifierAssertionWeakening, false);
  const initial = await json('ui-driver-result.json');
  assert.equal(initial.status, 'UNVERIFIED');
  assert.equal(initial.code, 'WINDOW_TIMEOUT');
  assert.deepEqual(initial.stages.map(s => s.name), ['WAIT_INSPECTOR', 'UI_DRIVER_STOPPED']);
  const { launch } = manifest.sameRunRecovery;
  assert.equal(launch.approvalMessage, 'msg_708b1a646ee5');
  assert.equal(launch.sameRun, true);
  assert.equal(launch.targetPid, 5100);
  assert.equal(launch.targetSession, 1);
  assert.equal(launch.targetOwner, 'DESKTOP-NTBK127\\小李');
  assert.equal(launch.controllerSession, 0);
  for (const key of ['newScheduledTasks', 'newProductStarts', 'newProbeStarts']) assert.equal(launch[key], 0);
  const driver = await json('ui-recovery-result.json');
  assert.equal(driver.status, 'UNVERIFIED');
  assert.equal(driver.code, 'UI_V1_BINDING');
  assert.equal(driver.stages[0].name, 'REATTACH_EXISTING_RUN');
  assert.equal(driver.stages.at(-1).name, 'UI_DRIVER_STOPPED');
  assert.equal((await bytes('ui-recovery-transport-exit.txt')).toString(), '1\n');
  const recoverySource = await bytes('automation/ui-recovery.mjs');
  assert.equal(sha(recoverySource), launch.sourceSha256);
  assert.equal(recoverySource.length, launch.sourceBytes);
  assert.match(recoverySource.toString(), /createRequire/u);
  assert.doesNotMatch(recoverySource.toString(), /node:child_process|\bspawn\s*\(|case(?:Workspace|Actions|Release)\.request|ipcMain|ipcRenderer|Date\.now\s*=/u);
  assert.deepEqual(manifest.sameRunRecovery.initialController, initial);
  assert.deepEqual(manifest.sameRunRecovery.recoveryController, driver);
  for (const name of ['ui-driver.mjs', 'auto.ps1']) {
    const raw = await bytes('automation/' + name);
    const row = deployment.pins.find(p => p.name === name);
    assert.deepEqual({ bytes: row.bytes, sha256: row.sha256 }, { bytes: raw.length, sha256: sha(raw) });
  }
  const driverSource = (await bytes('automation/ui-driver.mjs')).toString();
  assert.match(driverSource, /webContents\.executeJavaScript/u);
  assert.match(driverSource, /dialog\.showOpenDialog/u);
  assert.match(driverSource, /window\.confirm=\(\)=>true/u);
  assert.doesNotMatch(driverSource, /case(?:Workspace|Actions|Release)\.request|ipcMain|ipcRenderer|process\._debugProcess|Date\.now\s*=/u);
  for (const name of ['evidence.mjs', 'renderer.mjs']) {
    const raw = Buffer.from((await readFile(new URL(name, probe), 'utf8')).replaceAll('\r\n', '\n'));
    const row = deployment.pins.find(p => p.name.endsWith('/' + name));
    assert.equal(row.sha256, sha(raw));
  }
  const launcher = (await readFile(new URL('run.mjs', probe), 'utf8')).replaceAll('\r\n', '\n')
    .replace("[packageRoot, '--user-data-dir='", "[packageRoot, '--inspect=127.0.0.1:19377', '--user-data-dir='");
  assert.equal(deployment.pins.find(p => p.name.endsWith('/run.mjs')).sha256, sha(launcher));
});

test('the documented future UI wait rejects the static rollback label without rewriting this failed controller', async () => {
  const source = (await bytes('automation/ui-recovery.mjs')).toString();
  assert.ok(source.includes("textContent.includes('已发布版本')"));
  assert.ok(source.includes("if(!await hasPublishedV1(run))throw Error('UI_V1_BINDING')"));
  const panel = await readFile(new URL('../../desktop/renderer/src/ReleasePanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /回退到已发布版本/u);
  // Unit specification only: no new guest run, product patch, or applied controller fix.
  const published = (status, refreshDisabled, hasAlert) => !refreshDisabled && !hasAlert
    && /^已发布版本 [a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}。$/u.test(status);
  const success = '已发布版本 12345678-1234-4123-8123-123456789abc。';
  assert.equal(published('回退到已发布版本', false, false), false);
  assert.equal(published('计划已生成。发布时会重新核验全部输入。', false, false), false);
  assert.equal(published('已发布版本', false, false), false);
  assert.equal(published(success, true, false), false);
  assert.equal(published(success, false, true), false);
  assert.equal(published(success, false, false), true);
});

test('v7 leaves all frozen host, guest, v1-v6, and named historical archive protections identical', async () => {
  const comparison = await json('protection-comparison.json');
  for (const key of ['host', 'guest', 'namedArchives', 'historicalTasks']) assert.equal(comparison[key], 'MATCH');
  assert.deepEqual(await bytes('host-before.json'), await bytes('host-after.json'));
  const named = await json('named-archives-before.json');
  assert.equal(named.status, 'OBSERVED');
  assert.deepEqual(named.archives.map(row => row.path), [
    'C:\\WB08独立验收-R4-20261113', 'C:\\WB08独立验收-20261113', 'C:\\PaddleManual-20261115',
  ]);
  for (const row of named.archives) {
    assert.equal(row.exists, true);
    assert.equal(row.tree.algorithm, 'WB08-FILE-CONTENT-TREE-V1');
    assert.equal(row.tree.linkCount, 0);
    assert.ok(row.tree.fileCount > 30_000);
    assert.match(row.tree.treeSha256, /^[a-f0-9]{64}$/u);
  }
  assert.deepEqual(named, await json('named-archives-after.json'));
  const before = await json('guest-before.json'), after = await json('guest-after.json');
  for (const key of comparison.guestFields) assert.deepEqual(before[key], after[key], key);
  assert.equal(after.protection.cases, 49);
  assert.equal(after.protection.releases, 7);
  assert.deepEqual(after.network, network);
  assert.ok(comparison.guestFields.includes('v6Handoff'));
  assert.equal(after.v6Handoff.root.path, 'C:\\WB08B07v6');
  assert.deepEqual(comparison.guestDifferences, []);
});

test('v7 independently reads back removed task/staging, zero candidate processes, 19 original Ready tasks and 15 unchanged product pins', async () => {
  const final = await json('final-readback.json');
  assert.equal(final.machine, 'DESKTOP-NTBK127');
  assert.equal(final.remaining, false);
  assert.deepEqual(final.relatedTasks, []);
  assert.equal(final.candidateProcessCount, 0);
  assert.deepEqual(final.candidateProcesses, []);
  assert.equal(final.transportScratch.remaining, false);
  assert.equal(final.candidatePinsVerified, 15);
  assert.equal(final.uiControllerProcessCount, 0);
  assert.equal(final.preExistingTasks.length, 19);
  assert.ok(final.preExistingTasks.every(t => t.state === 'Ready'));
  assert.deepEqual(final.historicalTaskDefinitions, (await json('task-definitions-before.json')).historicalTaskDefinitions);
  assert.deepEqual(final.network, network);
  assert.deepEqual(final.rawReceipts, (await json('evidence-manifest.json')).files.slice(0, 3).map(({ name, guest }) => ({ name, ...guest })));
});
