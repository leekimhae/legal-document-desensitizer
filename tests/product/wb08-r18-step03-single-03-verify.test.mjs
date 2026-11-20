import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {assertNormalClose} from '../../artifacts/WB-08/r18-step03-single-20261120-03/local-tools/driver.mjs';
import {offlineEvidence} from '../../artifacts/WB-08/r18-step03-single-20261120-03/local-tools/network.mjs';

const root = 'artifacts/WB-08/r18-step03-single-20261120-03';
const main = 'state/main/';
const net = 'state/network/';
const received = main + 'received/';
const bytes = file => readFileSync(join(root, file));
const read = file => JSON.parse(bytes(file).toString('utf8').replace(/^\uFEFF/u, ''));
const hash = file => createHash('sha256').update(bytes(file)).digest('hex');
const record = read('execution-verification.json');
const result = read(received + 'result.json');

test('03 evidence binds the authorized manifest and the two one-time dispatches', () => {
  const {run, task, networkTask, manifestSha256} = record;
  assert.equal(record.guestBridgeState, 'READY');
  assert.equal(manifestSha256, hash('manifest.json'));
  assert.equal(manifestSha256, bytes('manifest.sha256').toString('utf8').trim());
  const manifest = read('manifest.json');
  assert.deepEqual([manifest.run, manifest.task, manifest.networkTask], [run, task, networkTask]);
  assert.deepEqual(read('authorization.json'), {
    run, manifestSha256, approvedSingleSpecial:true, fullR4Allowed:false, ocrAllowed:false, maxStarts:1,
    vmwareCable:{disconnected:true, source:'USER_CONFIRMED_THIS_TURN'},
  });
  assert.deepEqual(read(net + 'dispatch.claim.json'), {run, task:networkTask, manifestSha256});
  assert.deepEqual(read(main + 'run-dispatch.claim.json'), {run, task, manifestSha256});
  for (const [file, expected] of Object.entries(record.bindings)) assert.equal(hash(file), expected, file);
  const offline = offlineEvidence(manifestSha256);
  assert.deepEqual(record.network, {status:offline.result.status, dispatches:1, remaining:false, forceUsed:false});
  assert.equal(offline.result.network.find(row => row.name === 'Ethernet0').status, 'Disconnected');
});

test('03 ran admission and startup, then failed closed on the stale UIA node before creating a case', () => {
  const requests = readdirSync(join(root, main)).filter(name => /^request-\d{4}\.json$/u.test(name)).sort();
  assert.deepEqual(requests.map(name => read(main + name).id), ['admission', 'start', 'create']);
  assert.deepEqual([record.main.requestCount, record.main.dispatches, result.starts, result.chainFinished], [3, 1, 1, false]);
  const admission = read(received + 'response-0001.json').report;
  const start = read(received + 'response-0002.json').report;
  assert.equal(admission.status, 'READ_ONLY_ADMISSION_PASS');
  assert.equal(start.status, 'SPECIAL_PRODUCT_STARTED');
  const install = read('candidate.json').install;
  assert.equal(start.product.entry, install + '\\start-portable.cmd');
  assert.equal(start.product.mainPid, result.anchor.mainPid);
  assert.equal(start.product.startedUtc, result.anchor.startedUtc);
  assert.deepEqual(result.fault, {code:'R18_PRE_CREATE_BLOCKED', stage:'create'});
  assert.deepEqual(read(main + 'host-terminated.json'), record.main.driverStop);
  assert.equal(record.main.driverStop.retryAllowed, false);
  assert(!existsSync(join(root, received, 'response-0003.json')));

  const first = read(received + 'r18-pre-create-first.json');
  assert.deepEqual(first, record.main.preCreate);
  assert.deepEqual([first.status, first.reason, first.attempts, first.elapsedMs], ['BLOCKED', 'TREE_BLOCKED', 22, 19573]);
  const diagnostics = first.tree.treeDiagnostics;
  assert.deepEqual([diagnostics.failedIndex, diagnostics.enumeratedCount, diagnostics.property,
    diagnostics.subCondition, diagnostics.errorType, diagnostics.hresult],
  [51, 117, 'IsPassword', 'PROPERTY_READ_FAILED', 'System.Windows.Automation.ElementNotAvailableException', -2147220991]);
  const creation = read(received + 'recovery-and-task-readback.json').createEvidence;
  assert.deepEqual(creation, [{name:'r18-pre-create-first.json',
    bytes:bytes(received + 'r18-pre-create-first.json').length, sha256:hash(received + 'r18-pre-create-first.json')}]);
  assert.deepEqual(record.main.stages, {
    admission:admission.status, startup:start.status, preCreate:first.status, create:'NOT_REACHED', import:'NOT_REACHED',
    parse:'NOT_REACHED', categories02:'NOT_REACHED', detect:'NOT_REACHED', review03:'NOT_REACHED', group:'NOT_REACHED',
    resolve:'NOT_REACHED', snapshot:'NOT_REACHED',
  });
});

test('the current launch emitted only allowed recovery timing fields and timed out at route-records', () => {
  const timing = record.workspaceRecovery;
  const summary = read(received + 'workspace-recovery-summary.json');
  assert.deepEqual(summary.workspaceRecovery, [timing, {location:'packageName', status:'ABSENT', records:[]}]);
  assert.deepEqual([timing.location, timing.status, timing.fromCurrentLaunch], ['productName', 'PRESENT', true]);
  assert(Date.parse(timing.updatedUtc) >= Date.parse(result.anchor.startedUtc));
  assert(Date.parse(timing.updatedUtc) <= Date.parse(result.close.exitProof.exitUtc));
  assert.equal(timing.sha256, hash(received + 'workspace-recovery-productName.json'));
  assert.deepEqual(timing.records, read(received + 'workspace-recovery-productName.json'));
  assert.deepEqual(timing.records, [
    {phase:'mineru', elapsedMs:2075, outcome:'passed', code:null},
    {phase:'markitdown', elapsedMs:2184, outcome:'passed', code:null},
    {phase:'workspace-scan', elapsedMs:5042, outcome:'passed', code:null},
    {phase:'route-records', elapsedMs:17766, outcome:'failed', code:'TIMEOUT'},
    {phase:'startup', elapsedMs:25001, outcome:'failed', code:'TIMEOUT'},
  ]);
});

test('normal close has same-instance proof and both scheduled tasks were removed', () => {
  const close = read(received + 'close-proof.json');
  assertNormalClose(result, close);
  assert.deepEqual([result.status, close.status, close.closeCalls, close.forceUsed, record.main.remaining],
    ['FAIL', 'CLOSED', 1, false, false]);
  for (const [prefix, task] of [[received, record.task], [net, record.networkTask]]) {
    assert.deepEqual(read(prefix + 'cleanup.json'), {task, remaining:false, forceUsed:false,
      xmlSha256:hash(prefix + 'task.xml')});
    assert(bytes(prefix + 'task.xml').toString('utf8').includes('<URI>\\' + task + '</URI>'));
  }
  const readback = read(received + 'recovery-and-task-readback.json');
  assert.deepEqual([readback.task, readback.remaining, readback.state, readback.lastTaskResult],
    [record.task, false, null, null]);
});

test('the 01 output is present in both guest protection snapshots and all three comparisons pass', () => {
  const compare = read(main + 'protection-comparison.json');
  assert.deepEqual(record.protection, compare);
  assert.equal(compare.host.unchanged, true);
  assert.deepEqual(compare.host.before, read(main + 'host-protection-before.json'));
  assert.deepEqual(compare.host.after, read(main + 'host-protection-after.json'));
  assert.deepEqual(compare.host.before, compare.host.after);
  assert.equal(compare.offline.stagedSha256, read(main + 'stage-complete.json').networkSnapshotSha256);
  assert.deepEqual([compare.offline.unchanged, compare.offline.afterSha256], [true, compare.offline.stagedSha256]);
  const before = read(received + 'before.json');
  const after = read(received + 'after.json');
  assert.deepEqual(before.protection, after.protection);
  assert.deepEqual(before.network, after.network);
  const roots = before.protection.additionalRoots;
  const old = roots.find(row => row.root.endsWith('WB08-R18-Step03Single-20261120-01'));
  assert(old?.directories.some(row => row.path === old.root));
  assert.deepEqual([roots.length, before.protection.installPins.length, before.protection.flatEvidenceFiles.length],
    [68, 15, 10]);
  assert.deepEqual(compare.guest, {
    beforePresent:true, afterPresent:true, unchanged:true, networkUnchanged:true, oldOutputProtected:true,
    beforeSha256:hash(received + 'before.json'), afterSha256:hash(received + 'after.json'),
  });
});
