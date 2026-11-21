import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { validateOfflineResult } from '../../artifacts/WB-08/r4-round18-20261121-01/local-tools/network.mjs';

const dir = new URL('../../artifacts/WB-08/r4-round18-20261121-01/', import.meta.url);
const bytes = name => readFileSync(new URL(name, dir));
const json = name => JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/, ''));
const sha = data => createHash('sha256').update(data).digest('hex');
const summary = json('execution-verification.json');
const admin = json('state/main/administrative-readback.json');
const net = json('state/network/network-result.json');
const authorizedHash = 'ff637868335b5362a3e6f08060c4004c5bb1b818ee50e29bed78a7c0a0f46a70';

test('returned evidence binds authorization, the approved manifest and the unexpired bridge', () => {
  for (const [name, expected] of Object.entries(summary.evidence)) assert.equal(sha(bytes(name)), expected, name);
  const auth = json('authorization.json');
  assert.equal(sha(bytes('manifest.json')), authorizedHash);
  assert.equal(auth.manifestSha256, authorizedHash);
  assert.equal(auth.run, summary.run);
  assert.deepEqual(auth.vmwareCable, { disconnected: true, source: 'USER_CONFIRMED_THIS_TURN' });
  assert.equal(summary.bridge.state, 'READY');
  assert(Date.parse(summary.bridge.verifiedUtc) < Date.parse(summary.bridge.expiresAt));
  assert(Date.parse(summary.bridge.verifiedUtc) < Date.parse(net.utc));
});

test('single offline precheck passed, its XML matches cleanup and scheduler confirms both tasks absent', () => {
  validateOfflineResult(net);
  const claim = json('state/network/dispatch.claim.json');
  const cleanup = json('state/network/cleanup.json');
  assert.equal(claim.manifestSha256, authorizedHash);
  assert.equal(claim.task, summary.network.task);
  assert.equal(claim.run, summary.run);
  assert.deepEqual(cleanup, { task: claim.task, remaining: false, forceUsed: false, xmlSha256: sha(bytes('state/network/task.xml')) });
  assert.deepEqual(admin.tasks.map(x => [x.name, x.remaining]), [[summary.main.task, false], [claim.task, false]]);
  assert.equal(readdirSync(new URL('state/network/transport/', dir)).length, 11);
  assert.equal(summary.network.dispatches, 1);
});

test('main task was never staged, registered or dispatched and has no case, witness, or close result', () => {
  for (const name of ['stage.claim', 'staged.json', 'verified.json', 'dispatch.claim', 'result.json']) {
    assert.equal(existsSync(new URL('state/main/' + name, dir)), false);
  }
  assert.equal(existsSync(new URL('state/operator/', dir)), false);
  assert.equal(admin.guestRootPresent, false);
  assert.equal(admin.outputRootPresent, false);
  assert.equal(summary.verdict, 'STOPPED_BEFORE_MAIN_DISPATCH');
  assert.equal(summary.main.closeStatus, 'NOT_STARTED');
  for (const key of ['dispatches', 'starts', 'closeCalls', 'operatorCheckpoints']) assert.equal(summary.main[key], 0);
  assert.deepEqual(Object.keys(summary.checkpoints), ['B01','B02','B03','B04','B05','B06','B07','B08','B09']);
  assert(Object.values(summary.checkpoints).every(x => x === 'NOT_RUN'));
});

test('host snapshots and ten guest evidence pins match while full guest freeze is unobserved', () => {
  const before = json('state/main/before.json');
  assert.deepEqual(before, json('state/main/after.json'));
  const { identitySha256, ...content } = before;
  assert.match(identitySha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(content, json('manifest.json').protection.host);
  assert.deepEqual(admin.flatEvidence, net.flatEvidenceFiles);
  assert.equal(admin.flatEvidence.length, 10);
  assert.equal(summary.protection.fullGuestComparison, 'NOT_RUN');
});

test('the retrieved workspace recovery bytes predate this run and belong to the previous launch', () => {
  const [present, absent] = admin.recovery;
  const current = bytes('state/main/workspace-recovery.json');
  const old = readFileSync(new URL('../r18-step03-single-20261121-08/state/main/received/workspace-recovery-productName.json', dir));
  assert.equal(absent.present, false);
  assert.equal(present.bytes, current.length);
  assert.deepEqual(Buffer.from(present.base64, 'base64'), current);
  assert.equal(present.sha256, sha(current));
  assert.deepEqual(current, old);
  assert(Date.parse(present.updatedUtc) < Date.parse(summary.bridge.verifiedUtc));
  assert.equal(summary.workspaceRecovery.attribution, 'PRE_EXISTING_RUN_08');
});
