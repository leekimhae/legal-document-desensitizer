import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

// Replay 01 with its original validator and task builder from Git.
const revision = '4fd302f81fa348ef3fd541b2e4334cc6a009a4dd';
const transportPath = 'tools/wb08/p2-exit-measurement/transport.mjs';
const repo = new URL('../../', import.meta.url);
const historicalTransport = new URL(`${transportPath}?revision=${revision}`, repo);
const hooks = registerHooks({load(url, context, nextLoad) {
  if (url !== historicalTransport.href) return nextLoad(url, context);
  const source = execFileSync('git', ['cat-file', 'blob', `${revision}:${transportPath}`],
    {cwd:fileURLToPath(repo), encoding:'utf8'});
  return {format:'module', source, shortCircuit:true};
}});
const {
  assertAuthorization, assertMeasurement, assertMeasurementClaim, assertReturnInventory, buildTaskSpec,
  makeDispatchClaim, makeManifest, makeStageClaim, run, sha, sourceInputs, task,
} = await import(historicalTransport.href).finally(() => hooks.deregister());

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
