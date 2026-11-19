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

const patchedIdentity = Object.freeze({run: 'p2-snapshot-measurement-20261119-03', task: 'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-03'});
const patchedRoot = new URL(`../../artifacts/WB-08/${patchedIdentity.run}/`, import.meta.url);
const readPatched = name => readFileSync(new URL(name, patchedRoot));
const patchedResultBytes = readPatched('received/result.json');
const patchedResult = parseGuestJson(patchedResultBytes);
const patchedClaimBytes = readPatched('received/measurement.claim.json');
const patchedStage = parseGuestJson(readPatched('stage.claim.json'));
const patchedManifestBytes = readPatched('tools/manifest.json');
const patchedAuthorizationBytes = readPatched('authorization.json');
const patchedManifest = parseGuestJson(patchedManifestBytes);
const patchedPins = {
  manifestSha256: sha256(patchedManifestBytes),
  authorizationSha256: sha256(patchedAuthorizationBytes),
  probeSha256: patchedManifest.files[0].sha256,
};

test('run 03 original result and claim match the reviewed closure and zero-start scope', () => {
  assert.equal(patchedPins.manifestSha256, '9994ff3623123514442d9407370631d98462dfb0ccc7ff1fd61f2839c57d1c98');
  assert.equal(patchedPins.authorizationSha256, '00a1b913243fc91073ff3b3b10ccf204e69b4715ec0b6121a52f448a31592133');
  assert.equal(patchedManifest.run, patchedIdentity.run);
  assert.equal(patchedManifest.task, patchedIdentity.task);
  assertAuthorization(parseGuestJson(patchedAuthorizationBytes), patchedPins.manifestSha256, patchedIdentity);
  assert.deepEqual(patchedStage, {
    ...patchedIdentity,
    root: 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\' + patchedIdentity.run,
    nonce: 'adb6edc5-6fb8-49d0-9482-495910641a3a',
    manifestSha256: patchedPins.manifestSha256, authorizationSha256: patchedPins.authorizationSha256,
  });
  assertMeasurement(patchedResult, patchedPins, patchedStage.nonce, patchedIdentity);
  assertMeasurementClaim(parseGuestJson(patchedClaimBytes), patchedResult, patchedIdentity);
  assert.equal(patchedResult.status, 'OBSERVED');
  assert.equal(patchedResult.gateCode, null);
  assert.equal(patchedResult.measurements, 1);
  assert.equal(patchedResult.productStarts, 0);
  assert.equal(patchedResult.uiaSamples, 0);
  assert.equal(patchedResult.permits, 0);
  assert.equal(patchedResult.cleanupVerified, true);
});

test('run 03 returned all seven frames with no snapshot budget failure', () => {
  const {reasonCode, captureStartMs, captureDeadlineMs, lastFrameMs, frames, budgetChecks} = patchedResult.measurement;
  assert.equal(reasonCode, 'NOT_REPRODUCED');
  assert.deepEqual([captureStartMs, captureDeadlineMs, lastFrameMs], [500, 2000, 629]);
  assert.deepEqual(frames.map(frame => frame.baselineRowAllowanceMs), [0, 18, 4, 0, 0, 0, 0]);
  assert.deepEqual(frames.map(frame => [
    frame.entryMs, frame.previousLastFrameMs, frame.entryGapMs,
    frame.sourceStartedMs, frame.sourceReturnedMs, frame.sourceElapsedMs, frame.returnGapMs,
    frame.bookedMs, frame.rowStartMs, frame.rowEndMs, frame.frameEndMs,
  ]), [
    [333, null, null, 345, 362, 17, null, 374, 381, 399, 406],
    [410, 362, 48, 414, 422, 8, 60, 423, 424, 428, 429],
    [432, 422, 10, 433, 438, 5, 16, 440, 441, 450, 450],
    [511, 438, 73, 520, 527, 7, 89, 529, 529, 540, 542],
    [564, 527, 37, 565, 569, 4, 42, 570, 571, 578, 579],
    [590, 569, 21, 591, 597, 6, 28, 599, 600, 613, 614],
    [620, 597, 23, 621, 629, 8, 32, 631, 631, 642, 642],
  ]);
  assert.ok(frames.every(frame => frame.sourceCalled && frame.sourceReturned));
  assert.ok(frames.every(frame => frame.rowFailureIndex === null && frame.rowFailureMs === null && frame.reasonCode === null));
  assert.equal(budgetChecks.length, 85);
  assert.ok(budgetChecks.every(check => check.reasonCode === null));
  const ticks = budgetChecks.filter(check => check.check === 'TICK_END');
  assert.deepEqual(ticks.map(check => [check.frameSequence, check.atMs]), [[4, 548], [5, 580], [6, 615], [7, 643]]);
  assert.deepEqual(ticks.slice(0, -1).map(({frameSequence, atMs}) => frames[frameSequence].entryMs - atMs), [16, 10, 5]);
});

test('run 03 guest inventory and task cleanup attest the original bytes and removed task', () => {
  const resultSha256 = 'ea20bbb641a32808b312475da5095aeeee28a5e0e1f9047df469db8a95efea2a';
  const claimSha256 = '84b1ef1efd35c57deba426171538376ea096291735003138aa655e71f2244aa3';
  assert.equal(sha256(patchedResultBytes), resultSha256);
  assert.equal(sha256(patchedClaimBytes), claimSha256);
  const inventoryBytes = readPatched('received/return-inventory-dda3e447-aaf1-4968-b7fa-79c8ebe00fa4.json');
  assert.equal(sha256(inventoryBytes), 'a8571bd6d10dfb7dbdc5e61e2b76df8e55d88833b81806364feec51eb7bf3a68');
  assert.deepEqual(parseGuestJson(inventoryBytes), {run: patchedIdentity.run, files: [
    {name: 'result.json', exists: true, bytes: patchedResultBytes.length, sha256: resultSha256},
    {name: 'measurement.claim.json', exists: true, bytes: patchedClaimBytes.length, sha256: claimSha256},
  ]});

  const spec = buildTaskSpec(patchedPins.manifestSha256, patchedPins.authorizationSha256, patchedPins.probeSha256,
    patchedStage.nonce, patchedIdentity);
  const taskArgumentSha256 = 'fc7f60ecd66b0b6b2b90bfe0db74c9c9b8c98076cfe2b0eaaa7859fe8c79cdb9';
  assert.equal(spec.actionSha, taskArgumentSha256);
  assert.deepEqual(parseGuestJson(readPatched('dispatch.claim.json')), {
    ...patchedIdentity, stageNonce: patchedStage.nonce, taskArgumentSha256,
    manifestSha256: patchedPins.manifestSha256, authorizationSha256: patchedPins.authorizationSha256,
  });
  const xmlBytes = readPatched('received/task.xml');
  const xmlSha256 = 'd9ffda73c1193ce1cd36a598b68a18aa6bc8bd0dc630a58a16e4dee64f8caa4a';
  assert.equal(sha256(xmlBytes), xmlSha256);
  assert.equal(xmlBytes.toString('utf8').match(/<Arguments>([^<]+)<\/Arguments>/u)?.[1], spec.argument);
  const cleanupBytes = readPatched('received/cleanup.json');
  assert.equal(sha256(cleanupBytes), '4c04f47add99c3cdb5f276463f5f5830ae45e862677eaf2d0d2b23e6aa0b0c93');
  assert.deepEqual(parseGuestJson(cleanupBytes), {...patchedIdentity, remaining: false, xmlSha256, resultSha256, taskArgumentSha256});
});
