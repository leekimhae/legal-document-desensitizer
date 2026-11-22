import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync} from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {readCentralDirectory, readEntry} from '../../tools/portable/zip-read.mjs';
import {assertAuthorization, quote, taskCommand} from '../../artifacts/WB-08/r4-round18-20261122-14/local-tools/common.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261122-14/local-tools/network.mjs';
import {transition} from '../../artifacts/WB-08/r4-round18-20261122-14/checks.mjs';

const root = new URL('../../artifacts/WB-08/r4-round18-20261122-14/', import.meta.url);
const file = name => new URL(name, root);
const bytes = name => readFileSync(file(name));
const json = name => JSON.parse(bytes(name));
const sha = data => createHash('sha256').update(data).digest('hex');
const main = name => json('state/main/' + name);
const network = name => json('state/network/' + name);
const summary = json('execution-verification.json');
const manifest = json('manifest.json');
const terminal = main('result.json');
const admin = main('administrative-readback.json');
const packet = main('guest-evidence-packet.json');
const zip = fileURLToPath(file('state/main/guest-evidence-packet.zip'));
const guest = name => JSON.parse(readEntry(zip, name).data);

function evidenceFiles(folder) {
  return readdirSync(file(folder + '/'), {withFileTypes: true}).flatMap(entry => {
    const name = folder + '/' + entry.name;
    if (entry.isDirectory()) return evidenceFiles(name);
    assert(entry.isFile(), name);
    return name;
  });
}

test('R4-14 uses its locked package, valid bridge, one offline check and one main dispatch', () => {
  const pin = '36f64cecfb8219760b0fb8c1cff93d45af5c2a0dfd5233ffe98dbdeb47b1b42f';
  assert.equal(manifest.run, 'r4-round18-20261122-14');
  assert.equal(sha(bytes('manifest.json')), pin);
  assert.equal(summary.manifestSha256, pin);
  assertAuthorization(file('authorization.json'), pin);
  const bridge = json('state/bridge-ready.json');
  assert.equal(bridge.state, 'READY');
  assert(Date.parse(bridge.observedBeforeNetworkAt) <= Date.parse(bridge.checkedAt));
  assert(Date.parse(bridge.checkedAt) < Date.parse(bridge.expiresAt));
  assert.equal(validateOfflineResult(network('network-result.json')).status, 'R18_OFFLINE_CONTEXT_PASS');
  assert.equal(main('verified.json').manifestSha256, pin);
  assert.equal(manifest.businessSteps.length, 113);
  for (const [branch, task, claim] of [
    ['main', manifest.task, 'dispatch.claim'], ['network', manifest.networkTask, 'dispatch.claim.json'],
  ]) {
    assert.deepEqual(json('state/' + branch + '/' + claim), {run: manifest.run, task, manifestSha256: pin});
    assert.equal(summary[branch].remaining, false);
    const xml = bytes('state/' + branch + '/task.xml');
    assert(xml.toString('utf8').includes('<URI>\\' + task + '</URI>'));
    assert.deepEqual(json('state/' + branch + '/cleanup.json'), {
      task, remaining: false, forceUsed: false, xmlSha256: sha(xml),
    });
  }
});

test('administrative cleanup verifies the original task XML after visual confirmation and preserves the close receipt', () => {
  const closeout = main('administrative-closeout.json');
  const confirmation = main('manual-close-confirmation.json');
  const xml = bytes('state/main/task.xml');
  assert.deepEqual(admin.tasks.map(row => [row.name, row.remaining, row.state]),
    [[manifest.task, true, 'Ready'], [manifest.networkTask, false, undefined]]);
  assert.equal(confirmation.run, manifest.run);
  assert.equal(confirmation.task, manifest.task);
  assert.equal(confirmation.source, 'USER_VISUAL_CONFIRMATION');
  assert.equal(confirmation.windowClosed, true);
  assert.equal(confirmation.allDialogsClosed, true);
  assert.equal(confirmation.bridge.state, 'READY');
  assert(Date.parse(confirmation.recordedAt) < Date.parse(confirmation.bridge.expiresAt));
  assert(Date.parse(confirmation.recordedAt) <= Date.parse(closeout.verifiedAt));
  assert.equal(closeout.manualConfirmationSha256, sha(bytes('state/main/manual-close-confirmation.json')));
  const {task, guestRoot, configSha} = manifest;
  const binding = taskCommand(task, guestRoot, 'runner.ps1', manifest.files['payload/runner/runner.ps1'].sha256,
    ' -Root ' + quote(guestRoot) + ' -ConfigSha ' + quote(configSha));
  assert.equal(sha(binding.script), manifest.bindings.main);
  assert.equal(closeout.bindingSha256, manifest.bindings.main);
  assert.equal(closeout.argumentSha256, sha(binding.argument));
  assert(xml.toString('utf8').includes('<Arguments>' + binding.argument + '</Arguments>'));
  assert.equal(closeout.xmlSha256, sha(xml));
  assert.equal(main('cleanup.json').xmlSha256, closeout.xmlSha256);
  assert.equal(closeout.run, manifest.run);
  assert.equal(closeout.task, task);
  assert.equal(closeout.originalCloseStatus, terminal.closes[0].status);
  assert.deepEqual([closeout.addedDispatches, closeout.addedProductStarts, closeout.addedSamples, closeout.addedCloseCalls], [0, 0, 0, 0]);
  assert.deepEqual([closeout.remaining, closeout.networkRemaining, closeout.forceUsed], [false, false, false]);
  assert.deepEqual(summary.administrativeCloseout, closeout);
});

test('each completed transition binds a numbered response and guest acknowledgement', () => {
  let previous = 0;
  for (const id of summary.completed) {
    const done = main('completed-' + id + '.json');
    assert.equal(done.run, manifest.run);
    assert.equal(done.id, id);
    assert(done.seq > previous);
    previous = done.seq;
    assert.equal(done.sha256, sha(bytes('state/main/response-' + done.seq + '.json')));
    const request = {run: manifest.run, id, seq: done.seq};
    assert.deepEqual(guest('request-' + done.seq + '.json'), request);
    assert.deepEqual(guest('ack-' + done.seq + '.json'), {...request, decision: 'advance'});
  }
});

test('B01 binds six originals to their stored bytes and B02 returns to 02 after one parse submission', () => {
  const imported = main('step01-materials.json');
  const workspace = main('guest-positive-case.json');
  assert.equal(main('response-2.json').report.status, 'SINGLE_CASE_CREATED');
  assert.deepEqual(main('response-2.json').report.workspace, workspace);
  assert.equal(imported.workspace.workspaceId, workspace.workspaceId);
  assert.equal(imported.receipt.workspaceId, workspace.workspaceId);
  assert.equal(imported.status, 'PASS');
  assert.equal(imported.receiptCount, 1);
  assert.deepEqual(imported.receipt.rejected, []);
  assert.equal(imported.materials.length, 6);
  assert.equal(new Set(imported.materials.map(row => row.materialId)).size, 6);
  for (const row of imported.materials) {
    assert.equal(row.sourceBytes, row.receiptBytes);
    assert.equal(row.sourceBytes, row.storedBytes);
    assert.equal(row.sourceSha256, row.receiptSha256);
    assert.equal(row.sourceSha256, row.storedSha256);
  }
  const navigation = main('response-5.json').report;
  assert.equal(navigation.status, 'RETURNED_TO_02');
  assert.deepEqual(navigation, guest('step02-navigation.json'));
  assert.equal(navigation.workspaceId, workspace.workspaceId);
  assert.deepEqual(navigation.activation, guest('step02-activation-intent.json'));
  assert.equal(navigation.activation.intendedActivations, 1);
  assert.deepEqual(navigation.activation.materialIds, imported.materials.map(row => row.materialId));
  const times = [navigation.activation.utc, navigation.liveUtc, navigation.observedOn01, navigation.returnedAt].map(Date.parse);
  assert(times.every((value, index) => Number.isFinite(value) && (!index || value > times[index - 1])));
  const requests = Object.keys(packet.members).filter(name => /^request-\d+\.json$/u.test(name)).map(guest);
  assert.equal(requests.filter(row => row.id === 'parse').length, 1);
});

test('guest and host protection snapshots and independent evidence files match', () => {
  assert.equal(terminal.protectionUnchanged, true);
  for (const [prefix, key] of [['guest-', 'guestSha256'], ['', 'hostSha256']]) {
    const before = bytes('state/main/' + prefix + 'before.json');
    assert(before.equals(bytes('state/main/' + prefix + 'after.json')));
    assert.equal(summary.protection[key], sha(before));
  }
  assert.deepEqual(admin.flatEvidence, network('network-result.json').flatEvidenceFiles);
  const beforeFile = admin.files.find(f => f.name === 'before.json');
  assert.equal(summary.snapshot.beforeMs, Date.parse(beforeFile.updatedUtc) - Date.parse(admin.tasks[0].lastRunUtc));
  assert.equal(summary.snapshot.releaseFiles, main('guest-before.json').existingReleases.reduce((n, item) => n + item.fileCount, 0));
});

test('the first failed route was a source-bound MarkItDown timeout on TXT 02', () => {
  const receipt = main('response-13.json');
  for (let seq = 6; seq <= 12; seq++) {
    const pending = main('response-' + seq + '.json');
    assert.equal(pending.id, 'observe-parse');
    assert.equal(pending.report.routeCount, 0);
    assert.equal(transition(pending.id, pending.report), 'observe');
    assert.equal(guest('ack-' + seq + '.json').decision, 'observe');
  }
  assert.equal(receipt.id, 'observe-parse');
  assert.equal(receipt.report.workspaceSeen, true);
  assert.equal(receipt.report.page02, true);
  assert.deepEqual(receipt.report.errors, []);
  assert.equal(receipt.report.routeCount, 1);
  assert.deepEqual(receipt.report.materials.map(m => m.routes.length), [0, 1, 0, 0, 0, 0]);
  const material = receipt.report.materials[1];
  assert.equal(material.materialId, main('step01-materials.json').materials[1].materialId);
  assert.match(material.name, /^02-.+\.txt$/u);
  const [route] = material.routes;
  assert.deepEqual([route.sourceMatches, route.resultVerified, route.status, route.failureStage, route.errorCode, route.durationMs],
    [true, false, 'failed', 'engine', 'TIMEOUT', 86443]);
  assert.deepEqual(route.attempts.map(a => [a.engine, a.engineVersion, a.status, a.errorCode, a.durationMs]),
    [['markitdown', '0.1.7', 'failed', 'TIMEOUT', 86262]]);
  assert.throws(() => transition(receipt.id, receipt.report), {message: 'R18_OBSERVE_PARSE_RECEIPT_FAILED'});
  assert.equal(main('host-stop-verification.json').routeSha256, route.routeSha256);
  assert.equal(terminal.status, 'STOPPED');
  assert.equal(terminal.requests, 13);
  assert.deepEqual([terminal.fault.stage, terminal.fault.phase, terminal.fault.code],
    ['observe-parse', 'receipt', 'R18_OBSERVE_PARSE_RECEIPT_FAILED']);
  assert.deepEqual(summary.completed, ['start', 'create', 'import', 'verify-import', 'parse']);
  assert.equal(summary.overall, 'STOPPED_AT_B02_MARKITDOWN_TIMEOUT');
  assert.deepEqual(Object.values(summary.checkpoints), ['PASS', 'PARTIAL_MARKITDOWN_TIMEOUT', ...Array(7).fill('NOT_RUN')]);
  assert.equal(summary.main.operatorRequests, 0);
  assert(!Object.hasOwn(packet.members, 'ack-13.json'));
  assert(!Object.hasOwn(packet.members, 'request-14.json'));
});

test('the normal close request and later empty process inventory retain their distinct evidence', () => {
  assert.deepEqual(admin.launchDirectories, ['launch-start']);
  assert.deepEqual(terminal.closes, [{
    status: 'UNKNOWN', closeCalls: 1, normalCloseRequested: true, forceUsed: false,
    exitProof: null, remainingChecked: false, remaining: [],
  }]);
  assert.equal(summary.main.closeStatus, 'UNKNOWN');
  assert.equal(summary.main.forceUsed, false);
  assert.equal(summary.main.exitProof, null);
  assert.deepEqual(admin.candidateOrAnchorProcesses, []);
  assert(Date.parse(admin.utc) > Date.parse(admin.files.find(f => f.name === 'result.json').updatedUtc));
});

test('startup diagnostics belong to this launch and contain only the allowed timing fields', () => {
  const record = admin.recovery.find(row => row.key === 'productName');
  const timings = bytes('state/main/workspace-recovery.json');
  assert(timings.equals(Buffer.from(record.base64, 'base64')));
  assert.equal(sha(timings), record.sha256);
  assert(Date.parse(record.updatedUtc) >= Date.parse(main('guest-product-bound.json').startedUtc));
  assert.deepEqual(summary.workspaceRecovery.phases, JSON.parse(timings));
  for (const row of JSON.parse(timings)) assert.deepEqual(Object.keys(row).sort(), ['code', 'elapsedMs', 'outcome', 'phase']);
});

test('every archived ZIP member matches guest bytes and the evidence index covers every host receipt', () => {
  assert.deepEqual(readCentralDirectory(zip).map(row => row.name).sort(), Object.keys(packet.members).sort());
  assert.equal(packet.sha256, sha(bytes('state/main/guest-evidence-packet.zip')));
  assert.equal(packet.allCrcVerified, true);
  assert.equal(admin.files.length, Object.keys(packet.members).length);
  for (const row of admin.files) {
    const entry = readEntry(zip, row.name);
    assert(entry.crcAgrees && entry.sizeAgrees, row.name);
    assert.deepEqual(packet.members[row.name], {bytes: entry.bytes, sha256: entry.sha256});
    assert.deepEqual(packet.members[row.name], {bytes: row.bytes, sha256: row.sha256});
  }
  const names = ['authorization.json', 'manifest.json', ...evidenceFiles('state')].sort();
  assert.deepEqual(Object.keys(summary.evidence).sort(), names);
  for (const name of names) assert.equal(summary.evidence[name], sha(bytes(name)), name);
});

