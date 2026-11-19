import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {
  run, guestRoot, outputRoot, protectedRoots, recorderDefaults, required,
  diagnosticInputs, writeDiagnostic, digest, assertFlatEvidencePins, sourceBytePins, snapshotTrees,
} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const eleventh = path.resolve(root, '../p2-eleventh-20261119');
const eleventhRun = 'p2-readiness-diag-20261119-11';
const previousTools = path.join(eleventh, eleventhRun, 'tools');
const recorderRoot = path.resolve(root, '../../../tools/wb08/p2-recorder');
const recorderCommit = '71b6f7bb7e692778ea913ed0da370ed1b77e9d6d';
const metadataCommit = '5eebf1b46a7a2c18966f3d123ff45803735ba2b7';
const eleventhManifestSha256 = 'b393ae68fdff4af04ac2d5de5d394343df5d5032f954c20bd1d1c6a1923b99e0';
const eleventhArchiveSha256 = '8dad5b579a1fe142c5b838bc7795083d914e4b40c2bf3dc4ee8f6cc45278b03e';
const read = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
const pin = filename => {
  const stat = fs.lstatSync(filename);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), filename);
  return digest(fs.readFileSync(filename));
};
const localTools = ['diagnose.ps1', 'driver.mjs', 'prepare.mjs', 'transport.mjs'];
const patchedTools = ['recorder.ps1', 'runner.ps1', 'provider.ps1', 'query-pin.cs'];

function auditEleventhArchive() {
  const byName = new Map(snapshotTrees([eleventh]).files.map(({path: file, sha256}) => [
    path.relative(eleventh, file).split(path.sep).join('/'), sha256,
  ]));
  const closeoutPins = {
    'manual-close-confirmation.json': '06e6922958de8a14c824a239cda1860af1c3d4121e7615807f5fabf8acc8e1cc',
    [eleventhRun + '/received/task.xml']: '1663d91383e92cb9330c98f32ac0f30d04b65b3b86424ea8be52919b2f5f55be',
    [eleventhRun + '/received/completed-task-cleanup.json']: '563c0ab632e91af43c0b81b3c29f58a3ce83a9bc54ad8e452523b425684129cc',
    [eleventhRun + '/tools/manifest.json']: eleventhManifestSha256,
  };
  for (const [name, sha256] of Object.entries(closeoutPins)) {
    assert.equal(byName.get(name), sha256, 'P2_ELEVENTH_CLOSEOUT_PIN ' + name);
  }
  // Pin archive bytes and relative names without depending on checkout location or timestamps.
  const rows = [...byName.keys()].sort().map(name => [name, byName.get(name)]);
  assert.equal(rows.length, 108, 'P2_ELEVENTH_ARCHIVE_COUNT');
  assert.equal(digest(JSON.stringify(rows)), eleventhArchiveSha256, 'P2_ELEVENTH_ARCHIVE_PIN');
}

export function auditInputs() {
  auditEleventhArchive();
  const previousManifest = read(path.join(previousTools, 'manifest.json'));
  assert.equal(previousManifest.run, eleventhRun);
  const previousPin = name => previousManifest.files.find(row => row.name === name).sha256;
  const configPath = path.join(previousTools, 'config.json');
  assert.equal(pin(configPath), previousPin('config.json'), configPath);
  const config = read(configPath);
  assert.equal(config.run, eleventhRun);
  assert.deepEqual(protectedRoots.slice(0, -3), config.protection.additionalRoots);
  assert.deepEqual(protectedRoots.slice(-3), [config.guestRoot, config.outputRoot,
    String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-twelfth-network-precheck-20261119-12`]);
  assert.equal(protectedRoots.length, 40);
  assertFlatEvidencePins(config.protection.flatEvidenceFiles);
  Object.assign(config, {run, guestRoot, outputRoot, recorder: {...recorderDefaults}});
  config.protection.additionalRoots = [...protectedRoots];
  const sources = required.filter(name => name !== 'config.json').map(name => {
    if (localTools.includes(name)) return {name, source: path.join(root, 'local-tools', name)};
    if (patchedTools.includes(name)) return {name, source: path.join(recorderRoot, name)};
    const source = path.join(previousTools, name);
    assert.equal(pin(source), previousPin(name), source);
    return {name, source};
  });
  const {manifestBytes} = diagnosticInputs({config, sources});
  return {config, sources, manifestSha256: digest(manifestBytes)};
}

function main(mode) {
  assert.ok(['audit-inputs', 'build'].includes(mode));
  const {config, sources, manifestSha256} = auditInputs();
  const protectionPaths = config.protection.directories.length + config.protection.files.length +
    config.installPins.length + protectedRoots.length;
  if (mode === 'audit-inputs') {
    console.log(JSON.stringify({run, sources:sources.length, protectedRoots:protectedRoots.length,
      protectionPaths, flatEvidenceFiles:config.protection.flatEvidenceFiles.length,
      p1Sha256:sourceBytePins['readiness.ps1'], recorderSha256:sourceBytePins['recorder.ps1'],
      runnerSha256:sourceBytePins['runner.ps1'], providerSha256:sourceBytePins['provider.ps1'],
      queryPinSha256:sourceBytePins['query-pin.cs'], manifestSha256, eleventhManifestSha256,
      eleventhArchiveSha256, vmActions:0}));
    return;
  }
  const authorization = read(path.join(root, 'authorization.json'));
  assert.equal(authorization.run, run);
  assert.equal(authorization.approvedSingleDiagnostic, true);
  assert.equal(authorization.notR18, true);
  assert.equal(authorization.p3Authorized, false);
  assert.equal(authorization.vmwareCable.disconnected, true);
  assert.ok(['USER_CONFIRMED_THIS_TURN', 'VMWARE_DEVICE_MENU'].includes(authorization.vmwareCable.source));
  assert.equal(authorization.maxStarts, 1);
  assert.equal(authorization.maxSamples, 1);
  const netRoot = path.join(root, 'network-prerequisite');
  const network = read(path.join(netRoot, 'network-result.json'));
  const cleanup = read(path.join(netRoot, 'cleanup.json'));
  assert.equal(cleanup.task, 'WB08-P2-TWELFTH-NETWORK-20261119-12');
  assert.equal(cleanup.remaining, false);
  assert.equal(cleanup.forceUsed, false);
  assert.equal(cleanup.productStarts, 0);
  assert.equal(cleanup.uiaSamples, 0);
  assert.equal(pin(path.join(netRoot, 'task.xml')), cleanup.xmlSha256);
  assert.equal(network.run, run);
  assert.equal(network.kind, 'WB08_P2_TWELFTH_NETWORK_PREREQUISITE');
  assert.equal(network.status, 'P2_TWELFTH_OFFLINE_CONTEXT_PASS');
  for (const key of ['productStarts', 'uiaSamples']) assert.equal(network[key], 0);
  for (const key of ['networkChanged', 'diagnosticGuestRootExists', 'outputRootExists']) assert.equal(network[key], false);
  assert.equal(network.error, null);
  assert.deepEqual(network.candidateProcesses, []);
  assert.ok(network.network.length && network.network.every(row => row.status === 'Disconnected'));
  assert.equal(network.network.filter(row => row.name === 'Ethernet0').length, 1);
  const c = network.context;
  assert.equal(c.identity, config.account);
  assert.equal(c.session, config.session);
  assert.equal(c.elevated, false);
  assert.match(c.psVersion, /^5\.1\./u);
  assert.equal(c.apartment, 'STA');
  assert.equal(c.effectivePolicy, 'Restricted');
  assert.equal(c.processPolicy, null);
  assert.equal(Object.hasOwn(c, 'commandLine'), false);
  const scopes = ['CurrentUser', 'LocalMachine', 'MachinePolicy', 'Process', 'UserPolicy'];
  assert.deepEqual(c.scopes.map(s => s.scope).sort(), scopes);
  assert.ok(c.scopes.every(s => s.policy === 'Undefined'));
  assertFlatEvidencePins(network.flatEvidenceFiles);
  assert.deepEqual(network.flatEvidenceFiles, config.protection.flatEvidenceFiles);
  const target = path.join(root, run);
  const binding = path.join(root, 'deployment-binding.json');
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(binding), false);
  fs.mkdirSync(target);
  const result = writeDiagnostic({root: path.join(target, 'tools'), config, sources});
  assert.equal(result.manifestSha256, manifestSha256);
  fs.writeFileSync(binding, JSON.stringify({
    ...result, guestRoot, outputRoot, protectionPaths, flatEvidenceFiles: 10, recorderCommit, metadataCommit,
    networkSha256: pin(path.join(netRoot, 'network-result.json')),
    sourcePins: sources.map(({name, source}) => ({name, source: path.relative(process.cwd(), source), sha256: pin(source)})),
  }, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv[2]);
