import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  assertAuthorization, assertMeasurement, assertMeasurementClaim, buildTaskSpec, original10Gate, parseGuestJson,
} from '../../tools/wb08/p2-snapshot-measurement/transport.mjs';

const root = new URL('../../artifacts/WB-08/p2-snapshot-measurement-20261119-02/', import.meta.url);
const run = 'p2-snapshot-measurement-20261119-02';
const task = 'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-02';
const guestRoot = 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\' + run;
const archivedIdentity = Object.freeze({run,task});
const read = name => readFileSync(new URL(name, root));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const manifestBytes = read('tools/manifest.json');
const authorizationBytes = read('authorization.json');
const manifest = parseGuestJson(manifestBytes);
const pins = {
  manifestSha256: sha256(manifestBytes),
  authorizationSha256: sha256(authorizationBytes),
  probeSha256: manifest.files[0].sha256,
};
const stage = parseGuestJson(read('stage.claim.json'));
const resultBytes = read('received/result.json');
const result = parseGuestJson(resultBytes);
const claimBytes = read('received/measurement.claim.json');
const claim = parseGuestJson(claimBytes);
const inventoryName = 'received/return-inventory-4339a535-830e-435b-90fe-7a338cfd09c8.json';

test('run 02 original result and claim preserve the authorized scope and the closed scalar schema', () => {
  assert.equal(run, 'p2-snapshot-measurement-20261119-02');
  assert.equal(task, 'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-02');
  assert.equal(pins.manifestSha256, '6201d9b0d086f332daa19bfeade1190ac6b7a05e95c9c46a960e9b9460874efd');
  assert.equal(pins.authorizationSha256, '3bd62303df23dcc7fc116ae5c40c0ee562793ca0cc641517eb9bbe164f282e11');
  assert.equal(manifest.run, run);
  assert.equal(manifest.task, task);
  assert.deepEqual(manifest.files.slice(2), Object.entries(original10Gate()).map(([name, bytes]) => ({
    name, bytes: bytes.length, sha256: sha256(bytes),
  })));
  assertAuthorization(parseGuestJson(authorizationBytes), pins.manifestSha256, archivedIdentity);
  assert.deepEqual(stage, {
    run, task, root: guestRoot, nonce: '77ec225b-a016-4e87-8bc5-5b52fe669184',
    manifestSha256: pins.manifestSha256, authorizationSha256: pins.authorizationSha256,
  });
  assertMeasurement(result, pins, stage.nonce, archivedIdentity);
  assertMeasurementClaim(claim, result, archivedIdentity);
  assert.equal(result.status, 'OBSERVED');
  assert.equal(result.gateCode, null);
  assert.equal(result.measurements, 1);
  assert.equal(result.productStarts, 0);
  assert.equal(result.uiaSamples, 0);
  assert.equal(result.permits, 0);
  assert.equal(result.cleanupVerified, true);
});

test('run 02 first failure was the fifth entry gap, before a source call and before the capture deadline', () => {
  const {reasonCode, captureStartMs, captureDeadlineMs, lastFrameMs, frames, budgetChecks} = result.measurement;
  assert.equal(reasonCode, 'POLL_LAGGED+ENTRY');
  assert.deepEqual([captureStartMs, captureDeadlineMs, lastFrameMs], [549, 2049, 564]);
  assert.deepEqual(frames.map(frame => frame.phase), ['BASELINE', 'BASELINE', 'READY_REFRESH', 'CAPTURE', 'CAPTURE']);
  assert.deepEqual(frames.map(frame => frame.baselineRowAllowanceMs), [0, 74, 45, 0, 0]);
  assert.deepEqual(frames.map(frame => [
    frame.entryMs, frame.previousLastFrameMs, frame.entryGapMs,
    frame.sourceStartedMs, frame.sourceReturnedMs, frame.sourceElapsedMs, frame.returnGapMs,
    frame.bookedMs, frame.rowStartMs, frame.rowEndMs, frame.frameEndMs,
  ]), [
    [278, null, null, 288, 304, 16, null, 308, 310, 407, 414],
    [417, 304, 113, 419, 426, 7, 122, 427, 428, 473, 474],
    [476, 426, 50, 477, 491, 14, 65, 492, 492, 538, 539],
    [557, 491, 66, 559, 564, 5, 73, 566, 566, 630, 635],
    [690, 564, 126, null, null, null, null, null, null, null, null],
  ]);
  const finished = frames.slice(0, 4);
  assert.ok(finished.every(frame => frame.sourceCalled && frame.sourceReturned && frame.reasonCode === null));
  assert.ok(frames.every(frame => frame.rowFailureIndex === null && frame.rowFailureMs === null));
  const stopped = frames[4];
  assert.equal(stopped.sourceCalled, false);
  assert.equal(stopped.sourceReturned, false);
  assert.equal(stopped.reasonCode, reasonCode);
  const failure = {
    frameSequence: 5, phase: 'CAPTURE', check: 'FRAME_ENTRY', reasonCode,
    atMs: 690, lastFrameMs: 564, elapsedCaptureMs: 141, sinceLastFrameMs: 126,
  };
  assert.equal(budgetChecks.length, 50);
  assert.deepEqual(budgetChecks.filter(check => check.reasonCode !== null), [failure]);
  assert.deepEqual(budgetChecks.slice(-2), [{
    frameSequence: 4, phase: 'CAPTURE', check: 'TICK_END', reasonCode: null,
    atMs: 641, lastFrameMs: 564, elapsedCaptureMs: 92, sinceLastFrameMs: 77,
  }, failure]);
});

test('run 02 return inventory and task cleanup attest the exact guest bytes and removed task', () => {
  const resultSha256 = 'a43bfa716c86e0145588b96f598512bb2556db0d47da1d7d8c1ae05904904259';
  const claimSha256 = '4f563824895b919c47742cae4c46affdbde16f20a48e6aa10f1af1b0e6d78c09';
  assert.equal(sha256(resultBytes), resultSha256);
  assert.equal(sha256(claimBytes), claimSha256);
  const inventoryBytes = read(inventoryName);
  assert.equal(sha256(inventoryBytes), '3118620225734103430f60666efbfcb41a83905609c249c71e6ba49c02a2f9e2');
  assert.deepEqual(parseGuestJson(inventoryBytes), {run, files: [
    {name: 'result.json', exists: true, bytes: resultBytes.length, sha256: resultSha256},
    {name: 'measurement.claim.json', exists: true, bytes: claimBytes.length, sha256: claimSha256},
  ]});

  const spec = buildTaskSpec(pins.manifestSha256, pins.authorizationSha256, pins.probeSha256, stage.nonce, archivedIdentity);
  const taskArgumentSha256 = '960526114dd86e2510429a5e7b9068666e5fcd21bdd737ce1b38022ef93901e0';
  assert.equal(spec.actionSha, taskArgumentSha256);
  assert.deepEqual(parseGuestJson(read('dispatch.claim.json')), {
    run, task, stageNonce: stage.nonce, taskArgumentSha256,
    manifestSha256: pins.manifestSha256, authorizationSha256: pins.authorizationSha256,
  });
  const xmlBytes = read('received/task.xml');
  const xmlSha256 = '8883d3f03f9a5263f50e84ef3324660f0f30ed96d8a7ecf8d4d2f726237e9a2c';
  assert.equal(sha256(xmlBytes), xmlSha256);
  assert.equal(xmlBytes.toString('utf8').match(/<Arguments>([^<]+)<\/Arguments>/u)?.[1], spec.argument);
  const cleanupBytes = read('received/cleanup.json');
  assert.equal(sha256(cleanupBytes), '6df586bbccb75fc2864d66f78af2aea41771b10ff14647f0c8df458e90e80037');
  assert.deepEqual(parseGuestJson(cleanupBytes), {run, task, remaining: false, xmlSha256, resultSha256, taskArgumentSha256});
});
