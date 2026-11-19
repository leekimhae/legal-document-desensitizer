import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {makeAuthorization, original02Gate} from '../../tools/wb08/p2-exit-measurement/transport.mjs';

const transportPath = 'tools/wb08/p2-exit-measurement/transport.mjs';
const repo = new URL('../../', import.meta.url);

// Replay each guest run with its reviewed validator and task builder from Git.
function loadTransport(revision) {
  const historicalTransport = new URL(`${transportPath}?revision=${revision}`, repo);
  const hooks = registerHooks({load(url, context, nextLoad) {
    if (url !== historicalTransport.href) return nextLoad(url, context);
    const source = execFileSync('git', ['cat-file', 'blob', `${revision}:${transportPath}`],
      {cwd:fileURLToPath(repo), encoding:'utf8'});
    return {format:'module', source, shortCircuit:true};
  }});
  return import(historicalTransport.href).finally(() => hooks.deregister());
}

const {
  assertAuthorization, assertMeasurement, assertMeasurementClaim, assertReturnInventory, buildTaskSpec,
  makeDispatchClaim, makeManifest, makeStageClaim, run, sha, sourceInputs, task,
} = await loadTransport('4fd302f81fa348ef3fd541b2e4334cc6a009a4dd');

const root = new URL('../../artifacts/WB-08/p2-exit-measurement-20261119-01/', import.meta.url);
const read = name => readFileSync(new URL(name, root));
const parse = bytes => JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
const pins = {
  manifestSha256: 'e94720ad8b2e058a30c721ff34598c8e1dee395c532820c63eaf57ef3781ef94',
  authorizationSha256: '8e5c123f83f21ff526db2ceee6cf8d820c8eed60125eb182feb45987246def4b',
  resultSha256: '544337f7ac2210019241962c396888555e9185a1bdf0a008ba7c10e7c60c43f1',
  claimSha256: 'ed455c29d443efc42fef2be575e88338fdfbfaf539f9743ddc8b0193916d8e8d',
  inventorySha256: '8d7de7984575ac7077879a752d7d7c8c50116121f40004ca789b870a3012f6c1',
  cleanupSha256: 'e0a35aa8a4fb4c3e0ce5b57d0559ab29452263d4dd5ec7b2d19012deac6a4cf2',
  xmlSha256: '539d1a6eff8abab7e6b8c23c1d6d8d14d2096341562741da97292159e43b674e',
  taskArgumentSha256: 'ba9dd04c291dd7ff6dec1dfd7e1219e1384859d4e2d901785eb9c87d1577fd05',
};
const stageNonce = 'dc34a332-ddd9-4bc5-922f-2a0e384cf057';
const resultBytes = read('received/result.json');
const claimBytes = read('received/measurement.claim.json');
const result = parse(resultBytes);

test('guest result and claim bind the exact authorized 01 run and the closed scalar schema', () => {
  const manifestBytes = read('tools/manifest.json');
  const authorizationBytes = read('authorization.json');
  assert.equal(sha(manifestBytes), pins.manifestSha256);
  assert.equal(sha(authorizationBytes), pins.authorizationSha256);
  assert.deepEqual(parse(manifestBytes), makeManifest(sourceInputs()));
  assertAuthorization(parse(authorizationBytes), pins.manifestSha256);

  const stageBytes = read('stage.claim.json');
  assert.deepEqual(parse(stageBytes), makeStageClaim(pins, stageNonce));
  assert.deepEqual(read('stage-complete.json'), stageBytes);
  assert.equal(sha(resultBytes), pins.resultSha256);
  assert.equal(sha(claimBytes), pins.claimSha256);
  const inventoryBytes = read('received/return-inventory.json');
  assert.equal(sha(inventoryBytes), pins.inventorySha256);
  assert.deepEqual(assertReturnInventory(parse(inventoryBytes), name => read('received/' + name)), [resultBytes, claimBytes]);

  assertMeasurement(result, pins, stageNonce);
  assertMeasurementClaim(parse(claimBytes), result);
  assert.equal(result.run, 'p2-exit-measurement-20261119-01');
  assert.equal(result.task, 'WB08-P2-EXIT-MEASUREMENT-20261119-01');
  assert.equal(result.claimUtc, '2026-11-19T11:17:52.6296375Z');
  assert.deepEqual([result.measurements, result.maxMeasurements], [1, 1]);
  for (const key of ['sampleStarts', 'productStarts', 'uiaSamples', 'permits']) assert.equal(result[key], 0, key);
});

test('the warmup total limit was the first failure, before any sample frame or FILETIME proof', () => {
  assert.equal(result.status, 'OBSERVED');
  assert.equal(result.outcome, 'FAIL');
  assert.equal(result.errorCode, 'WARMUP_UNPROVEN');
  assert.equal(result.errorStage, 'WARMUP');
  assert.equal(result.reasonCode, 'P2_PROVIDER_WARMUP_TOTAL_LAGGED');
  assert.equal(result.warmupMs, 558.26);
  assert.equal(result.baselineFrames, 0);
  assert.equal(result.captureFrames, 0);
  for (const key of ['baselineReady', 'liveChecked', 'liveExited', 'exitChecked', 'exited', 'exactFiletimeUtc', 'sampleExited']) {
    assert.equal(result[key], false, key);
  }
  for (const key of [
    'snapshotMs', 'pinMs', 'metadataMs', 'liveExitMs', 'liveUtcNowMs', 'frameMs', 'frameGuardMs',
    'stdinCloseWaitMs', 'exitedExitMs', 'exitedUtcNowMs', 'liveCheckedUtc', 'exitUtc', 'checkedUtc',
    'substageCode', 'operationCode', 'fieldCode', 'nativeReasonCode',
  ]) assert.equal(result[key], null, key);
});

test('cleanup attests zero retained handles and the exact exported task before unregistration', () => {
  const manifest = parse(read('tools/manifest.json'));
  const {argument, actionSha} = buildTaskSpec({...pins, probeSha256:manifest.files[0].sha256}, stageNonce);
  assert.equal(actionSha, pins.taskArgumentSha256);
  assert.deepEqual(parse(read('dispatch.claim.json')), makeDispatchClaim(pins, stageNonce, actionSha));

  const xmlBytes = read('received/task.xml');
  assert.equal(sha(xmlBytes), pins.xmlSha256);
  assert.deepEqual(xmlBytes.subarray(0, 2), Buffer.from([0xff, 0xfe]));
  const xml = new TextDecoder('utf-16le', {fatal:true}).decode(xmlBytes);
  assert.ok(xml.includes(`<URI>\\${task}</URI>`));
  assert.ok(xml.includes('<LogonType>InteractiveToken</LogonType>'));
  assert.ok(xml.includes('<Command>C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe</Command>'));
  assert.ok(xml.includes(`<Arguments>${argument}</Arguments>`));

  const cleanupBytes = read('received/cleanup.json');
  assert.equal(sha(cleanupBytes), pins.cleanupSha256);
  assert.deepEqual(parse(cleanupBytes), {
    run, task, remaining:false, xmlSha256:pins.xmlSha256, resultSha256:pins.resultSha256, taskArgumentSha256:actionSha,
  });
  assert.equal(result.cleanupVerified, true);
  assert.equal(result.remainingHandles, 0);
});

const secondTransport = await loadTransport('c97be4f57fc742972e1e4fa17d58d104c4145f89');
const secondRoot = new URL('../../artifacts/WB-08/p2-exit-measurement-20261119-02/', import.meta.url);
const readSecond = name => readFileSync(new URL(name, secondRoot));
const secondPins = {
  manifestSha256: '3ca530a7a4b757f451b4d6789c25c84de95a98d8340be81adc14a4238df93905',
  authorizationSha256: 'cf081171bb8b8777e5ba9fef37a69e1574a8effca28699b802202bda2decd7d2',
  resultSha256: '00350378a8618a6ba89f4f80108dc98d50530c9313302b9751c13e58b1704190',
  claimSha256: 'ad8749ce93f7f7f0016b026a4f36eb2cbcc505eb667aeff060d88efc59425002',
  inventorySha256: '9ef8b8c465f97450caa1bc27ae4c33691926ac40f21ab937044b077fdbf62f4f',
  cleanupSha256: '3ab5477c7b00ab999d5370e3c190d4585a543a0b8541daf1465ff1bdfc1388d2',
  xmlSha256: '9b7169ca31c0f8f5496a97dc54d3d0bc87df6ee36148306b83b35ac53a6c6898',
  taskArgumentSha256: '894897399fc6d3093982d8091eaa1aa7148048ff7798c0e3b66a8e4038708f4b',
};
const secondNonce = 'e1b402fb-b684-4203-8d96-081ec27b859d';
const secondResultBytes = readSecond('received/result.json');
const secondResult = parse(secondResultBytes);

test('03 authorization pins the exact archived 02 result, one-use claim and completed cleanup', () => {
  original02Gate(fileURLToPath(secondRoot));
  const auth = makeAuthorization('a'.repeat(64));
  assert.equal(auth.run, 'p2-exit-measurement-20261119-03');
  assert.deepEqual([auth.secondExitResultSha256, auth.secondExitClaimSha256, auth.secondExitCleanupSha256],
    [secondPins.resultSha256, secondPins.claimSha256, secondPins.cleanupSha256]);
});

function verifyExitReceipts(transport, read, pins, nonce, resultBytes) {
  const manifestBytes = read('tools/manifest.json');
  const authorizationBytes = read('authorization.json');
  assert.equal(sha(manifestBytes), pins.manifestSha256);
  assert.equal(sha(authorizationBytes), pins.authorizationSha256);
  transport.assertAuthorization(parse(authorizationBytes), pins.manifestSha256);

  const stageBytes = read('stage.claim.json');
  assert.deepEqual(parse(stageBytes), transport.makeStageClaim(pins, nonce));
  assert.deepEqual(read('stage-complete.json'), stageBytes);

  const claimBytes = read('received/measurement.claim.json');
  const inventoryBytes = read('received/return-inventory.json');
  assert.equal(sha(resultBytes), pins.resultSha256);
  assert.equal(sha(claimBytes), pins.claimSha256);
  assert.equal(sha(inventoryBytes), pins.inventorySha256);
  assert.deepEqual(transport.assertReturnInventory(parse(inventoryBytes), name => read('received/' + name)),
    [resultBytes, claimBytes]);
  const result = parse(resultBytes);
  transport.assertMeasurement(result, pins, nonce);
  transport.assertMeasurementClaim(parse(claimBytes), result);
  assert.deepEqual([result.measurements, result.maxMeasurements, result.sampleStarts], [1, 1, 1]);
  for (const key of ['productStarts', 'uiaSamples', 'permits']) assert.equal(result[key], 0, key);
}

test('02 authorization, stage, and original scalar receipts bind the single zero-product measurement', () => {
  verifyExitReceipts(secondTransport, readSecond, secondPins, secondNonce, secondResultBytes);
  assert.equal(secondResult.run, 'p2-exit-measurement-20261119-02');
  assert.equal(secondResult.task, 'WB08-P2-EXIT-MEASUREMENT-20261119-02');
  assert.equal(secondResult.claimUtc, '2026-11-19T12:42:07.9846005Z');
});

test('02 completes warmup and records the first-frame gap failure before either FILETIME proof', () => {
  const expected = {
    status: 'OBSERVED', outcome: 'FAIL', errorCode: 'CAPTURE_UNPROVEN', errorStage: 'EXIT',
    reasonCode: 'P2_RECORDER_POLL_LAGGED', substageCode: 'CALL_POSTCHECK', operationCode: 'UTC_NOW',
    fieldCode: 'CAPTURE_BUDGET', nativeReasonCode: null,
    warmupMs: 209.062, warmupAcquirePinMs: 15.092, warmupQueryMs: 5.701, warmupOwnerMs: 4.773,
    warmupWindowApiMs: 5.523, warmupProviderMetadataMs: 45.829, warmupExitProofMs: 36.668,
    warmupReleaseTemporaryPinMs: 5.623, warmupInternalTotalMs: 178.659,
    baselineFrames: 2, baselineReady: true, captureFrames: 1,
    snapshotMs: 3.731, pinMs: 2.699, metadataMs: 21.492, liveExitMs: 17.132, liveUtcNowMs: 15.438,
    frameMs: 159.474, frameGuardMs: 113, stdinCloseWaitMs: null, exitedExitMs: null, exitedUtcNowMs: null,
    liveChecked: false, liveExited: false, liveCheckedUtc: null,
    exitChecked: false, exited: false, exitUtc: null, checkedUtc: null, exactFiletimeUtc: false,
  };
  for (const [key, value] of Object.entries(expected)) assert.equal(secondResult[key], value, key);
});

function verifyExitCleanup(transport, read, pins, nonce, result) {
  const manifest = parse(read('tools/manifest.json'));
  const {run, task, buildTaskSpec, makeDispatchClaim} = transport;
  const {argument, actionSha} = buildTaskSpec({...pins, probeSha256:manifest.files[0].sha256}, nonce);
  assert.equal(actionSha, pins.taskArgumentSha256);
  assert.deepEqual(parse(read('dispatch.claim.json')), makeDispatchClaim(pins, nonce, actionSha));

  const xmlBytes = read('received/task.xml');
  assert.equal(sha(xmlBytes), pins.xmlSha256);
  assert.deepEqual(xmlBytes.subarray(0, 2), Buffer.from([0xff, 0xfe]));
  const xml = new TextDecoder('utf-16le', {fatal:true}).decode(xmlBytes);
  assert.ok(xml.includes(`<URI>\\${task}</URI>`));
  assert.ok(xml.includes('<LogonType>InteractiveToken</LogonType>'));
  assert.ok(xml.includes('<Command>C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe</Command>'));
  assert.ok(xml.includes(`<Arguments>${argument}</Arguments>`));

  const cleanupBytes = read('received/cleanup.json');
  assert.equal(sha(cleanupBytes), pins.cleanupSha256);
  assert.deepEqual(parse(cleanupBytes), {
    run, task, remaining:false, xmlSha256:pins.xmlSha256, resultSha256:pins.resultSha256, taskArgumentSha256:actionSha,
  });
  assert.equal(result.cleanupVerified, true);
  assert.equal(result.sampleExited, true);
  assert.equal(result.remainingHandles, 0);
}

test('02 original cleanup verifies the sample exit, handle count, and exact unregistered task', () => {
  verifyExitCleanup(secondTransport, readSecond, secondPins, secondNonce, secondResult);
});

const thirdTransport = await loadTransport('eb01320504658eba1e9156537f78cbdc81b3f4f7');
const thirdRoot = new URL('../../artifacts/WB-08/p2-exit-measurement-20261119-03/', import.meta.url);
const readThird = name => readFileSync(new URL(name, thirdRoot));
const thirdPins = {
  manifestSha256:'3de93df88cd4c71b415b45b62c7b4d095b36ea71a1ce9a77a2debf1db8a093e2',
  authorizationSha256:'e9065510bfe8be225c94c366c99a59ff03448c07e8b290e64b6878b536fdf507',
  resultSha256:'62d13c4ec6d37b0c290591cfbce1383864692511aaa8dec6a1de97c02708c651',
  claimSha256:'42202a3ed431254a3f52ec4014da69d3225a3a33257ec7f698b3a4fdefc251c0',
  inventorySha256:'45fe5cd926db5f30b2fa388f2b62c3630a1ed92d8340b196f07bda2b892b5279',
  cleanupSha256:'dc42898852f72575861727b5b674eeede60b962261986ce47c36032c178ad6a7',
  xmlSha256:'b116456eb72ba8c124507b7d11499c219659608718d1a996fb6e005ac36004a7',
  taskArgumentSha256:'f99cfd3c6f47354c2d25a751c7463dc7ee875d83111394e3e187e61be03ccf03',
};
const thirdNonce = 'b5d63f30-5533-43d7-bebb-0d088297f687';
const thirdResultBytes = readThird('received/result.json');
const thirdResult = parse(thirdResultBytes);

test('03 original scalar evidence binds the authorized one-use guest measurement', () => {
  verifyExitReceipts(thirdTransport, readThird, thirdPins, thirdNonce, thirdResultBytes);
  assert.equal(thirdResult.run,'p2-exit-measurement-20261119-03');
  assert.equal(thirdResult.task,'WB08-P2-EXIT-MEASUREMENT-20261119-03');
  assert.equal(thirdResult.claimUtc,'2026-11-19T15:03:37.1025501Z');
});

test('03 proves the live frame and blocks at the post-STDIN EXIT precheck', () => {
  const expected = {
    status:'OBSERVED', outcome:'FAIL', errorCode:'EXIT_PROOF_UNPROVEN', errorStage:'EXIT',
    reasonCode:'P2_RECORDER_POLL_LAGGED', substageCode:'CALL_PRECHECK', operationCode:'EXIT_PROOF',
    fieldCode:'CAPTURE_BUDGET', nativeReasonCode:null,
    warmupMs:239.353, warmupAcquirePinMs:17.802, warmupQueryMs:10.253, warmupOwnerMs:7.233,
    warmupWindowApiMs:7.236, warmupProviderMetadataMs:40.629, warmupExitProofMs:91.618,
    warmupReleaseTemporaryPinMs:7.316, warmupInternalTotalMs:205.022,
    baselineFrames:2, baselineReady:true, captureFrames:1,
    snapshotMs:6.16, pinMs:4.748, metadataMs:12.04, liveExitMs:0.408, liveUtcNowMs:0.917,
    frameMs:59.327, frameGuardMs:43, liveChecked:true, liveExited:false, liveCheckedUtc:'2026-11-19T15:03:38.8023707Z',
    stdinCloseWaitMs:11.377, exitedExitMs:null, exitedUtcNowMs:null,
    exitChecked:false, exited:false, exitUtc:null, checkedUtc:null, exactFiletimeUtc:false,
  };
  for (const [key,value] of Object.entries(expected)) assert.equal(thirdResult[key], value, key);
});

test('03 original cleanup binds the sample exit, no handles, and verified task unregistration', () => {
  verifyExitCleanup(thirdTransport, readThird, thirdPins, thirdNonce, thirdResult);
});
