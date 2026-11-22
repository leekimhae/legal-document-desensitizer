import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {assertAuthorization} from '../../artifacts/WB-08/r4-round18-20261122-12/local-tools/common.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261122-12/local-tools/network.mjs';
import {readCentralDirectory, readEntry} from '../../tools/portable/zip-read.mjs';

const root = new URL('../../artifacts/WB-08/r4-round18-20261122-12/', import.meta.url);
const file = name => new URL(name, root);
const bytes = name => readFileSync(file(name));
const json = name => JSON.parse(bytes(name));
const sha = data => createHash('sha256').update(data).digest('hex');
const main = name => json('state/main/' + name);
const network = name => json('state/network/' + name);
const summary = json('execution-verification.json');
const manifest = json('manifest.json');
const terminal = main('result.json');
const readback = main('administrative-readback.json');
const packet = main('guest-evidence-packet.json');
const zip = fileURLToPath(file('state/main/guest-evidence-packet.zip'));
const guest = name => JSON.parse(readEntry(zip, name).data);

function evidenceNames(folder) {
  return readdirSync(file(folder + '/'), {withFileTypes: true}).flatMap(entry => {
    const name = folder + '/' + entry.name;
    if (entry.isDirectory()) return evidenceNames(name);
    assert(entry.isFile(), name);
    return name;
  });
}

test('the locked manifest, ready bridge and two single dispatches bind safe scheduler cleanup', () => {
  const manifestSha256 = sha(bytes('manifest.json'));
  assert.equal(manifestSha256, 'a9dc6ccd01cdccca401bad339d86a2c818011c4fbf68384df6cca320da29675f');
  assert.equal(summary.manifestSha256, manifestSha256);
  assertAuthorization(file('authorization.json'), manifestSha256);
  assert.deepEqual(summary.bridge, json('state/bridge-ready.json'));
  assert.equal(summary.bridge.state, 'READY');
  assert(Date.parse(summary.bridge.observedBeforeNetworkAt) <= Date.parse(summary.bridge.checkedAt));
  assert(Date.parse(summary.bridge.checkedAt) < Date.parse(summary.bridge.expiresAt));
  assert.equal(manifest.businessSteps.length, 113);
  assert.equal(main('verified.json').manifestSha256, manifestSha256);
  const offline = network('network-result.json');
  validateOfflineResult(offline);
  assert.equal(summary.network.status, offline.status);
  for (const [branch, task, claim] of [
    ['network', manifest.networkTask, 'dispatch.claim.json'],
    ['main', manifest.task, 'dispatch.claim'],
  ]) {
    assert.equal(summary[branch].dispatches, 1);
    assert.deepEqual(json(`state/${branch}/${claim}`), {run: manifest.run, task, manifestSha256});
    const xml = bytes(`state/${branch}/task.xml`);
    assert(xml.toString('utf8').includes('<URI>\\' + task + '</URI>'));
    assert.deepEqual(json(`state/${branch}/cleanup.json`), {
      task, remaining: false, forceUsed: false, xmlSha256: sha(xml),
    });
    assert.equal(summary[branch].remaining, false);
  }
});

test('B01 proves a new bound workspace and an exact six-material import', () => {
  assert.deepEqual(summary.completed, ['start', 'create', 'import', 'verify-import']);
  for (const [index, id] of summary.completed.entries()) {
    const seq = index + 1;
    assert.deepEqual(main('completed-' + id + '.json'), {
      run: manifest.run, id, seq, sha256: sha(bytes(`state/main/response-${seq}.json`)),
    });
    assert.deepEqual(guest(`ack-${seq}.json`), {run: manifest.run, id, seq, decision: 'advance'});
  }
  const created = main('guest-positive-case.json');
  const receipt = main('step01-materials.json');
  assert.equal(main('response-2.json').report.status, 'SINGLE_CASE_CREATED');
  assert.deepEqual(main('response-2.json').report.workspace, created);
  assert.equal(receipt.status, 'PASS');
  assert.equal(receipt.workspace.workspaceId, created.workspaceId);
  assert.equal(receipt.receipt.workspaceId, created.workspaceId);
  assert.equal(receipt.receiptCount, 1);
  assert.deepEqual(receipt.receipt.rejected, []);
  assert.equal(new Set(receipt.materials.map(row => row.materialId)).size, 6);
  assert.equal(main('response-3.json').report.selected.length, 6);
  for (const row of receipt.materials) {
    assert.equal(row.sourceBytes, row.receiptBytes);
    assert.equal(row.sourceBytes, row.storedBytes);
    assert.equal(row.sourceSha256, row.receiptSha256);
    assert.equal(row.sourceSha256, row.storedSha256);
  }
  assert.deepEqual(summary.import, {selected: 6, verified: 6, receiptCount: 1, allSourceReceiptStoredMatch: true});
});

test('B02 passes the live signal and stops at 01 navigation without claiming parse or OCR completion', () => {
  assert.equal(summary.overall, 'STOPPED_AT_B02_PARSE_WAIT_01_FAILED');
  assert.equal(terminal.status, 'STOPPED');
  assert.equal(terminal.requests, 5);
  assert.deepEqual(terminal.fault, summary.main.fault);
  assert.deepEqual(terminal.fault, {
    stage: 'parse', phase: 'wait-01', code: 'R18_PARSE_WAIT_01_FAILED',
    exceptionType: 'System.Management.Automation.RuntimeException', hresult: -2146233087,
  });
  assert.deepEqual(guest('request-5.json'), {run: manifest.run, id: 'parse', seq: 5});
  const activation = main('guest-step02-activation-intent.json');
  assert.equal(activation.intendedActivations, 1);
  assert.equal(activation.workspaceId, main('guest-positive-case.json').workspaceId);
  assert.deepEqual(activation.materialIds, main('step01-materials.json').materials.map(row => row.materialId));
  const parseUi = bytes('payload/runner/parse-ui.ps1').toString('utf8');
  assert.match(parseUi, /Invoke-R18ParsePattern \$pattern\s+\$Progress\.phase='live-signal'\s+\$live=Wait-R18ParseLiveSignal \$WorkspaceId \$Progress/u);
  assert.match(parseUi, /Invoke-StepElement \$link\s+\$Progress\.phase='wait-01'/u);
  assert.deepEqual(summary.parse, {
    activationIntentUtc: activation.utc, intendedActivations: 1, invokeReturned: true,
    liveSignalGatePassed: true, nav01InvokeReturned: true, navigationReceipt: false,
    parsedResultsVerified: false, ocrVerified: false, intentToExitMs: 11467,
  });
  assert.equal(summary.parse.intentToExitMs, Date.parse(summary.main.exitProof.exitUtc) - Date.parse(activation.utc));
  assert.deepEqual(Object.values(summary.checkpoints), ['PASS', 'PARSE_WAIT_01_STOPPED', ...Array(7).fill('NOT_RUN')]);
  for (const name of ['response-5.json', 'ack-5.json', 'request-6.json', 'step02-navigation.json', 'step02-settled-originals.json']) {
    assert(!Object.hasOwn(packet.members, name), name);
  }
  assert(!existsSync(file('state/operator/')));
  assert.equal(summary.main.operatorRequests, 0);
});

test('one launch ended by normal close with same-PID proof and no remaining process', () => {
  assert.deepEqual(readback.launchDirectories, ['launch-start']);
  assert.deepEqual(summary.main.launches, readback.launchDirectories);
  assert.deepEqual(readback.tasks.map(row => [row.name, row.remaining]), [[manifest.task, true], [manifest.networkTask, false]]);
  assert.equal(readback.tasks[0].state, 'Ready');
  assert.equal(readback.tasks[0].lastTaskResult, 0);
  assert.equal(terminal.closes.length, 1);
  const [close] = terminal.closes;
  const anchor = main('guest-product-bound.json');
  assert.equal(close.status, 'CLOSED');
  assert.equal(close.status, summary.main.closeStatus);
  assert.equal(close.closeCalls, 1);
  assert.equal(close.normalCloseRequested, true);
  assert.equal(close.forceUsed, false);
  assert.equal(close.forceUsed, summary.main.forceUsed);
  assert.equal(close.remainingChecked, true);
  assert.deepEqual(close.remaining, []);
  assert.deepEqual(close.exitProof, summary.main.exitProof);
  assert.deepEqual([close.exitProof.checked, close.exitProof.exited, close.exitProof.pid, close.exitProof.startedUtc, close.exitProof.source],
    [true, true, anchor.mainPid, anchor.startedUtc, 'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE']);
  assert(Date.parse(close.exitProof.exitUtc) > Date.parse(close.exitProof.startedUtc));
});

test('before/after protection, startup timings and all archived bytes verify', () => {
  const host = bytes('state/main/before.json');
  const guestBefore = bytes('state/main/guest-before.json');
  assert(host.equals(bytes('state/main/after.json')));
  assert(guestBefore.equals(bytes('state/main/guest-after.json')));
  assert.equal(terminal.protectionUnchanged, true);
  assert.deepEqual(summary.protection, {
    host: 'MATCH', guest: 'MATCH', flatEvidence: 'MATCH', hostSha256: sha(host), guestSha256: sha(guestBefore),
  });
  assert.deepEqual(readback.flatEvidence, network('network-result.json').flatEvidenceFiles);
  const pin = name => readback.files.find(row => row.name === name);
  const before = Date.parse(pin('before.json').updatedUtc);
  const timing = summary.snapshot;
  assert.equal(timing.beforeMs, before - Date.parse(readback.tasks[0].lastRunUtc));
  assert.equal(timing.beforeMs, 23372);
  assert.equal(timing.guestDispatchToBeforeMs, before - Date.parse(pin('task-dispatch.claim').createdUtc));
  assert.equal(timing.exitToAfterMs, Date.parse(pin('after.json').updatedUtc) - Date.parse(summary.main.exitProof.exitUtc));
  assert.equal(timing.bytesEach, guestBefore.length);
  assert.equal(timing.releaseFiles, JSON.parse(guestBefore).existingReleases.reduce((sum, row) => sum + row.fileCount, 0));
  const recovery = readback.recovery.find(row => row.key === 'productName');
  const startup = bytes('state/main/workspace-recovery.json');
  assert(startup.equals(Buffer.from(recovery.base64, 'base64')));
  assert(Date.parse(recovery.updatedUtc) > Date.parse(summary.main.exitProof.startedUtc));
  assert.equal(sha(startup), summary.workspaceRecovery.sha256);
  assert.deepEqual(JSON.parse(startup), summary.workspaceRecovery.phases);
  assert.equal(summary.workspaceRecovery.phases.find(row => row.phase === 'startup').elapsedMs, 8345);
  assert.equal(summary.workspaceRecovery.startupMs, 8345);
  assert.equal(packet.allCrcVerified, true);
  assert.equal(sha(bytes('state/main/guest-evidence-packet.zip')), packet.sha256);
  assert.equal(packet.sha256, summary.guestPacket.sha256);
  assert.equal(Object.keys(packet.members).length, 38);
  assert.deepEqual(readCentralDirectory(zip).map(row => row.name).sort(), Object.keys(packet.members).sort());
  for (const row of readback.files) {
    const entry = readEntry(zip, row.name);
    assert(entry.crcAgrees && entry.sizeAgrees, row.name);
    assert.deepEqual(packet.members[row.name], {bytes: entry.bytes, sha256: entry.sha256});
    assert.deepEqual(packet.members[row.name], {bytes: row.bytes, sha256: row.sha256});
  }
  const expected = ['authorization.json', 'manifest.json', ...evidenceNames('state')].sort();
  assert.equal(expected.length, 242);
  assert.deepEqual(Object.keys(summary.evidence).sort(), expected);
  for (const [name, digest] of Object.entries(summary.evidence)) assert.equal(sha(bytes(name)), digest, name);
});
