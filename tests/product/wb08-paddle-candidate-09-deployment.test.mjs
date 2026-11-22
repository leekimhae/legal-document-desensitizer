import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../../artifacts/WB-08/paddle-20261122-09/', import.meta.url);
const read = file => JSON.parse(readFileSync(new URL(file,root),'utf8').replace(/^\uFEFF/,''));
const candidate = read('candidate.json');
const bridge = read('guest-deployment/bridge.json');
const before = read('guest-deployment/preflight-verified.json');
const result = read('guest-deployment/verified.json');
const buildCheck = read('candidate-self-check.json');
const transport = readFileSync(new URL('guest-deployment/transport.jsonl',root),'utf8').trim().split(/\r?\n/).map(JSON.parse);

test('guest deployment ran within the live bridge session after observing a disconnected Ethernet0', () => {
  assert.equal(bridge.state,'READY');
  assert.ok(Date.parse(bridge.checkedAt) < Date.parse(bridge.expiresAt));
  const start = transport.find(row => row.label === 'install-once' && row.ok);
  assert.ok(start && Date.parse(start.utc) < Date.parse(bridge.expiresAt));
  assert.equal(before.status,'PASS');
  assert.equal(before.installExisted,false);
  assert.equal(before.parentExisted,false);
  for (const row of [before.context,result.context]) {
    assert.deepEqual(row.adapters,[{name:'Ethernet0',status:'Disconnected'}]);
    assert.equal(row.usableDefaultRoutes,0);
    assert.equal(row.unmappedDefaultRoutes,0);
  }
  assert.equal(transport.filter(row => row.label === 'install-once' && row.action === 'run-guest').length,1);
  assert.equal(transport.filter(row => row.action === 'stage-file' && row.label.endsWith('.zip') && row.ok).length,1);
});

test('guest ZIP, portable manifest and all fifteen installed files match the original build', () => {
  const hash = name => createHash('sha256').update(readFileSync(new URL('guest-deployment/' + name,root))).digest('hex');
  assert.equal(hash('preflight-verified.json'),'ab130bbe950da1d259f5f4ea203884810bf0c12946d3a649e806a9c4a9eaa153');
  assert.equal(hash('verified.json'),'6d06e7f88bc8e5bf7ead1d1c4e9732957e439850131f0e009c776ce650ea9f90');
  assert.equal(result.status,'PASS');
  assert.deepEqual([result.id,result.install,result.archive.sha256,result.archive.bytes,result.members,result.portableManifestSha256],
    [candidate.id,candidate.install,candidate.sha256,candidate.bytes,candidate.entries,candidate.payloadManifestSha256]);
  assert.equal(result.pins.length,15);
  assert.deepEqual(result.pins,candidate.pins);
});

test('guest portable launcher independently verified all content, both embedded runtimes and the engine', () => {
  const {report,exitCode,elapsedMs} = result.selfCheck;
  assert.equal(exitCode,0);
  assert.equal(report.conclusion,'PORTABLE-SELF-CHECK-OK');
  assert.deepEqual(report.problems,[]);
  assert.deepEqual(report.counts,buildCheck.report.counts);
  assert.deepEqual(report.runtime,buildCheck.report.runtime);
  assert.deepEqual([report.profile,report.rootIsLauncherParent,report.engine.coreInsideRoot,report.engine.status,
    report.engine.report.findingCount,report.engine.report.categoriesFound],['full',true,true,0,1,['email']]);
  assert.deepEqual(report.launch,buildCheck.report.launch);
  assert.ok(elapsedMs > 0 && result.unpackMs > 0);
});

test('guest closure accounts for historical tasks, zero Candidate 09 tasks or processes, and free space', () => {
  const inventory = read('guest-deployment/inventory.json');
  const after = result.context;
  assert.equal(inventory.tasks.length,before.context.relatedScheduledTaskCount);
  assert.equal(after.relatedScheduledTaskCount,before.context.relatedScheduledTaskCount);
  assert.ok(inventory.tasks.every(task => task.state === 'Ready'));
  assert.deepEqual([after.totalScheduledTasks,after.scheduledTaskSetSha256],
    [before.context.totalScheduledTasks,before.context.scheduledTaskSetSha256]);
  assert.match(after.scheduledTaskSetSha256,/^[0-9a-f]{64}$/);
  assert.deepEqual([after.candidateProcessCount,after.candidate09TaskCount],[0,0]);
  assert.ok(Number.isSafeInteger(after.freeBytes) && after.freeBytes > 0);
});
