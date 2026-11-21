import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateOfflineResult } from '../../artifacts/WB-08/r4-round18-20261121-03/local-tools/network.mjs';

const dir = new URL('../../artifacts/WB-08/r4-round18-20261121-03/', import.meta.url);
const bytes = name => readFileSync(new URL(name, dir));
const json = name => JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/, ''));
const sha256 = data => createHash('sha256').update(data).digest('hex');
const summary = json('execution-verification.json');
const admin = json('state/main/administrative-readback.json');
const terminal = json('state/main/result.json');
const offline = json('state/network/network-result.json');
const main = name => json('state/main/' + name);

test('one authorized manifest binds both dispatches and all returned evidence', () => {
  for (const [file,digest] of Object.entries(summary.evidence)) assert.equal(sha256(bytes(file)),digest,file);
  const auth = json('authorization.json');
  assert.equal(summary.manifestSha256,sha256(bytes('manifest.json')));
  assert.equal(auth.manifestSha256,summary.manifestSha256);
  assert.deepEqual(auth.vmwareCable,{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'});
  assert.equal(auth.maxDispatches,1);
  assert(Date.parse(summary.bridge.verifiedUtc)<Date.parse(summary.bridge.expiresAt));
  for (const [file,scope] of [['state/network/dispatch.claim.json',summary.network],['state/main/dispatch.claim',summary.main]]) {
    assert.deepEqual(json(file),{run:summary.run,task:scope.task,manifestSha256:summary.manifestSha256});
    assert.equal(scope.dispatches,1);
  }
});

test('offline precheck passed and its export matches cleanup, while the unresolved main task remains registered', () => {
  validateOfflineResult(offline);
  const cleanup = json('state/network/cleanup.json');
  assert.deepEqual(cleanup,{task:summary.network.task,remaining:false,forceUsed:false,xmlSha256:sha256(bytes('state/network/task.xml'))});
  const [task,network] = admin.tasks;
  assert.deepEqual(network,{name:summary.network.task,remaining:false});
  assert.equal(task.name,summary.main.task);
  assert.equal(task.state,'Ready');
  assert.equal(task.remaining,true);
  assert.equal(summary.main.remaining,true);
  assert.deepEqual(terminal.closes,[{status:'UNKNOWN',closeCalls:1,normalCloseRequested:false,forceUsed:false,exitProof:null,remainingChecked:false,remaining:[]}]);
  assert.equal(summary.main.closeStatus,'UNKNOWN');
  assert.equal(summary.main.manualCloseConfirmationPending,true);
});

test('B01 reached the filled create intent, then stopped before parent confirmation and all downstream stages', () => {
  assert.equal(terminal.status,'STOPPED');
  assert.equal(terminal.fault.stage,'create');
  assert.deepEqual(terminal.fault,summary.main.fault);
  assert.equal(summary.overall,'STOPPED_AT_B01_CREATE');
  assert.equal(summary.checkpoints.B01,'STOPPED_AT_CREATE');
  assert.equal(Object.keys(summary.checkpoints).length,9);
  assert(Object.values(summary.checkpoints).slice(1).every(status=>status==='NOT_RUN'));
  assert.deepEqual(admin.launchDirectories,['launch-start']);
  assert.equal(main('guest-r18-pre-create-first.json').status,'READY_TO_FILL');
  assert.equal(main('guest-r18-pre-create-filled.json').status,'READY_TO_CREATE');
  assert.deepEqual(main('guest-create-intent.json').product,main('guest-product-bound.json'));
  assert.equal(main('host-run-fault.json').whileWaitingFor,'response-2.json');
  assert.equal(main('host-run-fault.json').code,'R18_TERMINAL_STOP');
  assert(admin.files.every(x=>!['response-2.json','request-3.json','positive-case.json','parent-intent.json'].includes(x.name)));
  assert.deepEqual(summary.completed,['start']);
});

test('end-to-end snapshot timing and guest and host comparisons match the actual receipts', () => {
  const before = bytes('state/main/guest-before.json');
  const {snapshot} = summary;
  const file = name => admin.files.find(row=>row.name===name);
  assert.equal(snapshot.startedUtc,admin.tasks[0].lastRunUtc);
  assert.equal(snapshot.beforeUtc,file('before.json').updatedUtc);
  assert.equal(snapshot.readyUtc,file('ready.json').updatedUtc);
  assert.equal(snapshot.afterUtc,file('after.json').updatedUtc);
  assert.equal(snapshot.beforeMs,Date.parse(snapshot.beforeUtc)-Date.parse(snapshot.startedUtc));
  assert.equal(snapshot.readyMs,Date.parse(snapshot.readyUtc)-Date.parse(snapshot.startedUtc));
  assert.equal(snapshot.afterUpperBoundMs,Date.parse(snapshot.afterUtc)-Date.parse(file('create-intent.json').updatedUtc));
  assert.equal(snapshot.bytesEach,before.length);
  const guest = JSON.parse(before);
  assert.equal(guest.releaseSnapshotAlgorithm,'WB08-RELEASE-TREE-METADATA-V1');
  assert.equal(guest.existingReleases.length,6);
  assert.equal(guest.existingReleases.reduce((count,row)=>count+row.fileCount,0),124449);
  assert.equal(snapshot.releaseSummaryBytes,Buffer.byteLength(JSON.stringify(guest.existingReleases)));
  assert.equal(terminal.protectionUnchanged,true);
  assert(before.equals(bytes('state/main/guest-after.json')));
  assert(bytes('state/main/before.json').equals(bytes('state/main/after.json')));
  assert.equal(summary.protection.guestSha256,sha256(before));
  assert.deepEqual(admin.flatEvidence,offline.flatEvidenceFiles);
});

test('recovery bytes belong to this launch and the guest packet passed integrity checks', () => {
  const record = admin.recovery.find(item=>item.key==='productName');
  const recovery = bytes('state/main/workspace-recovery.json');
  assert.deepEqual(recovery,Buffer.from(record.base64,'base64'));
  assert.equal(sha256(recovery),record.sha256);
  assert(Date.parse(record.updatedUtc)>Date.parse(main('guest-product-bound.json').startedUtc));
  assert.equal(JSON.parse(recovery).find(row=>row.phase==='startup').elapsedMs,summary.workspaceRecovery.startupMs);
  const packet = main('guest-evidence-packet.json');
  assert.equal(packet.allCrcVerified,true);
  assert.equal(packet.sha256,sha256(bytes('state/main/guest-evidence-packet.zip')));
  assert.equal(Object.keys(packet.members).length,summary.guestPacket.members);
  assert.equal(packet.members['launch-start/start.claim.json'].bytes,132);
});

test('manual confirmation authorizes only the scoped administrative unregister', () => {
  const manual = json('closeout/manual-close-confirmation.json');
  const closeout = json('closeout/administrative-closeout.json');
  const cleanup = json('closeout/cleanup.json');
  const xml = bytes('closeout/task.xml');
  assert.deepEqual(manual,{run:summary.run,task:summary.main.task,source:'USER_CONFIRMED_THIS_TURN',
    windowClosed:true,originalCloseStatus:'UNKNOWN',forceUsed:false});
  assert.equal(closeout.manualCloseSha256,sha256(bytes('closeout/manual-close-confirmation.json')));
  assert.equal(closeout.terminalSha256,sha256(bytes('state/main/result.json')));
  assert.equal(closeout.manifestSha256,summary.manifestSha256);
  assert.equal(closeout.task,summary.main.task);
  assert.equal(closeout.remaining,false);
  assert.deepEqual([closeout.addedLaunches,closeout.addedSamples,closeout.addedCloseCalls,closeout.forceUsed],[0,0,0,false]);
  assert.deepEqual(cleanup,{task:manual.task,remaining:false,forceUsed:false,xmlSha256:sha256(xml)});
  assert.equal(closeout.xmlSha256,cleanup.xmlSha256);
  assert(xml.toString('utf8').includes('<URI>\\'+manual.task+'</URI>'));
  assert.doesNotMatch(bytes('closeout/export.ps1').toString(),/Unregister-ScheduledTask/);
  assert.match(bytes('closeout/unregister.ps1').toString(),/R18_ADMIN_XML_DRIFT[\s\S]+Unregister-ScheduledTask/);
});
