import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateOfflineResult } from '../../artifacts/WB-08/r4-round18-20261121-02/local-tools/network.mjs';
import { steps } from '../../artifacts/WB-08/r4-round18-20261121-02/plan.mjs';

const dir = new URL('../../artifacts/WB-08/r4-round18-20261121-02/', import.meta.url);
const bytes = name => readFileSync(new URL(name, dir));
const json = name => JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/, ''));
const sha256 = input => createHash('sha256').update(input).digest('hex');
const summary = json('execution-verification.json');
const terminal = json('state/main/result.json');
const admin = json('state/main/administrative-readback.json');
const network = json('state/network/network-result.json');

test('one approved manifest binds the receipts, the bridge and both dispatch claims', () => {
  for (const [file,digest] of Object.entries(summary.evidence)) assert.equal(sha256(bytes(file)),digest,file);
  const authorization = json('authorization.json');
  const manifestSha256 = sha256(bytes('manifest.json'));
  assert.equal(summary.manifestSha256,manifestSha256);
  assert.equal(authorization.manifestSha256,manifestSha256);
  assert.deepEqual(authorization.vmwareCable,{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'});
  assert.equal(authorization.maxDispatches,1);
  assert.equal(summary.bridge.state,'READY');
  assert(Date.parse(summary.bridge.verifiedUtc)<Date.parse(summary.bridge.expiresAt));
  assert(Date.parse(summary.bridge.verifiedUtc)<Date.parse(network.utc));
  for (const [file,expected] of [['state/network/dispatch.claim.json',summary.network],['state/main/dispatch.claim',summary.main]]) {
    assert.deepEqual(json(file),{run:summary.run,task:expected.task,manifestSha256});
    assert.equal(expected.dispatches,1);
  }
});

test('offline closure and final administrative status use the actual task inventory', () => {
  validateOfflineResult(network);
  const closure = json('state/network/cleanup.json');
  assert.equal(closure.xmlSha256,sha256(bytes('state/network/task.xml')));
  assert.equal(closure.remaining,false);
  assert.equal(summary.network.status,'R18_OFFLINE_CONTEXT_PASS');
  for (const expected of [summary.main,summary.network]) {
    assert.equal(admin.tasks.find(row=>row.name===expected.task).remaining,expected.remaining);
  }
  assert.deepEqual(admin.flatEvidence,network.flatEvidenceFiles);
});

test('per-step reports and the terminal receipt distinguish completed steps and safe closure', () => {
  assert.equal(terminal.run,summary.run);
  assert.deepEqual(terminal.fault,summary.main.fault);
  assert.equal(terminal.closes.at(-1)?.status??'NOT_STARTED',summary.main.closeStatus);
  assert(terminal.closes.every(close=>close.forceUsed===false));
  let previous=0;
  for (const [i,id] of summary.completed.entries()) {
    assert.equal(id,steps[i].id);
    const step=json('state/main/completed-'+id+'.json');
    assert.equal(step.id,id);
    assert(step.seq>previous);
    assert.equal(step.sha256,sha256(bytes('state/main/response-'+step.seq+'.json')));
    previous=step.seq;
  }
  assert.equal(Object.keys(summary.checkpoints).length,9);
  assert.equal(summary.overall,'STOPPED_BEFORE_B01');
  assert(Object.values(summary.checkpoints).every(status=>status==='NOT_RUN'));
  assert.equal(terminal.requests,1);
  assert.deepEqual(admin.launchDirectories,[]);
  assert(admin.files.every(row=>!/^(request|response)-/.test(row.name)));
  assert.deepEqual(summary.completed,[]);
});

test('the host stop preceded readiness and protection compared byte-for-byte', () => {
  const delay = json('state/main/schedule-after-wait.json');
  const hostFault = json('state/main/host-run-fault.json');
  assert.equal(hostFault.code,'R18_RECEIPT_TIMEOUT');
  assert.equal(hostFault.readyBudgetMs,1800000);
  assert.equal(json('state/main/guest-stop.json').reason,'R18_HOST_STOP');
  assert.equal(bytes('state/main/guest-task-dispatch.claim').length,0);
  assert(Date.parse(delay.files.stop.utc)<Date.parse(delay.files.ready.utc));
  assert.equal(terminal.protectionUnchanged,true);
  assert(bytes('state/main/guest-before.json').equals(bytes('state/main/guest-after.json')));
  assert(bytes('state/main/before.json').equals(bytes('state/main/after.json')));
  assert.equal(summary.protection.guestSha256,sha256(bytes('state/main/guest-before.json')));
});

test('the guest packet is complete and the recovery bytes belong to the earlier launch', () => {
  const packet = json('state/main/guest-evidence-packet.json');
  const files = Object.keys(packet.members);
  assert.equal(packet.allCrcVerified,true);
  assert.equal(files.length,summary.guestPacket.members);
  assert(files.includes('stop.json') && files.includes('ready.json') && files.includes('task-dispatch.claim'));
  assert.equal(packet.sha256,sha256(bytes('state/main/guest-evidence-packet.zip')));
  const previous = new URL('../r18-step03-single-20261121-08/state/main/received/workspace-recovery-productName.json',dir);
  assert(bytes('state/main/workspace-recovery.json').equals(readFileSync(previous)));
  assert.equal(summary.workspaceRecovery.attribution,'PRE_EXISTING_RUN_08');
  assert(Date.parse(summary.workspaceRecovery.updatedUtc)<Date.parse(summary.bridge.verifiedUtc));
});

test('administrative closeout verified the exact task before unregistering and added no product work', () => {
  const closeout = json('closeout/administrative-closeout.json');
  const cleanup = json('closeout/cleanup.json');
  const xml = bytes('closeout/task.xml');
  assert.equal(closeout.run,summary.run);
  assert.equal(closeout.task,summary.main.task);
  assert.equal(closeout.manifestSha256,summary.manifestSha256);
  assert.equal(closeout.terminalSha256,sha256(bytes('state/main/result.json')));
  assert.equal(closeout.previousCloseStatus,'NOT_STARTED');
  assert.equal(closeout.schedulerBefore,'Ready');
  assert.deepEqual(cleanup,{task:closeout.task,remaining:false,forceUsed:false,xmlSha256:sha256(xml)});
  assert.equal(closeout.remaining,false);
  assert.equal(closeout.forceUsed,false);
  assert.equal(closeout.addedLaunches+closeout.addedSamples+closeout.addedCloseCalls,0);
  assert.equal(closeout.xmlSha256,cleanup.xmlSha256);
  assert.equal(closeout.cleanupSha256,sha256(bytes('closeout/cleanup.json')));
  assert(xml.toString('utf8').includes('<URI>\\'+closeout.task+'</URI>'));
  assert.doesNotMatch(bytes('closeout/export.ps1').toString(), /Unregister-ScheduledTask/);
  const script = bytes('closeout/unregister.ps1').toString();
  assert(script.indexOf('R18_ADMIN_XML_DRIFT') < script.indexOf('Unregister-ScheduledTask'));
});
