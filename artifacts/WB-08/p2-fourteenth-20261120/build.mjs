import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {
  run, guestRoot, outputRoot, protectedRoots, recorderDefaults, required, recorderCommit,
  diagnosticInputs, writeDiagnostic, digest, assertFlatEvidencePins, sourceBytePins, snapshotTrees,
} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const thirteenth = path.resolve(root, '../p2-thirteenth-20261119');
const thirteenthRun = 'p2-readiness-diag-20261119-13';
const previousTools = path.join(thirteenth, thirteenthRun, 'tools');
const recorderRoot = path.resolve(root, '../../../tools/wb08/p2-recorder');
const thirteenthManifestSha256 = '555586a4eada171d30b23a177b1f51a7c5326d6a807af7f46659fd4e126ef7ba';
const thirteenthArchiveFiles = 103;
const thirteenthArchiveSha256 = 'd4b8bc6f3d58b936acf116212efbebd0c0dba3be4e427fe95883a316d0d5d585';
const thirteenthCloseoutPins = {
  'manual-close-confirmation.json': 'eb3e717c0b869bf8fcccf34a902fbaaa360f57cbea68ea11bfb99c613e30692c',
  [thirteenthRun + '/received/task.xml']: 'e43c28a1f6abbe27c20be20071f9177c92e4c4a21d9a0804d1a953931bc44aa2',
  [thirteenthRun + '/received/completed-task-cleanup.json']: 'b6546bf4d1ceba6b6e56d81d43b323a36dad222567cf4569659ccf04436d1f43',
  [thirteenthRun + '/received/result.json']: '35eb40d5550a4450703e8b5c91f7cac1212753bef1b6e0a57d14336db7b8101f',
  [thirteenthRun + '/received/close-proof.json']: 'd9ceb967903443b5e383077ba2dd01d38ee4837cf1885d2ff3b97a25264c7c80',
  [thirteenthRun + '/tools/manifest.json']: thirteenthManifestSha256,
};
const read = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
const pin = filename => {
  const stat = fs.lstatSync(filename);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), filename);
  return digest(fs.readFileSync(filename));
};
const localTools = ['diagnose.ps1', 'driver.mjs', 'prepare.mjs', 'transport.mjs'];
const patchedTools = ['recorder.ps1', 'runner.ps1', 'provider.ps1', 'query-pin.cs', 'native-entry.ps1'];

function archivePins(directory) {
  return new Map(snapshotTrees([directory]).files.map(({path: file, sha256}) => [
    path.relative(directory, file).split(path.sep).join('/'), sha256,
  ]));
}

function auditArchives() {
  const byName = archivePins(thirteenth);
  for (const [name, sha256] of Object.entries(thirteenthCloseoutPins)) {
    assert.equal(byName.get(name), sha256, 'P2_THIRTEENTH_CLOSEOUT_PIN ' + name);
  }
  // Pin archive bytes and relative names without depending on checkout location or timestamps.
  const rows = [...byName.keys()].sort().map(name => [name, byName.get(name)]);
  assert.equal(rows.length, thirteenthArchiveFiles, 'P2_THIRTEENTH_ARCHIVE_COUNT');
  assert.equal(digest(JSON.stringify(rows)), thirteenthArchiveSha256, 'P2_THIRTEENTH_ARCHIVE_PIN');
}

export function auditInputs() {
  auditArchives();
  const previousManifest = read(path.join(previousTools, 'manifest.json'));
  assert.equal(previousManifest.run, thirteenthRun);
  const previousPin = name => previousManifest.files.find(row => row.name === name).sha256;
  const configPath = path.join(previousTools, 'config.json');
  assert.equal(pin(configPath), previousPin('config.json'), configPath);
  const config = read(configPath);
  assert.equal(config.run, thirteenthRun);
  const guestBase = path.win32.dirname(guestRoot);
  assert.equal(config.protection.additionalRoots.length, 46);
  assert.deepEqual(protectedRoots.slice(0, 46), config.protection.additionalRoots);
  assert.deepEqual(protectedRoots.slice(46), [config.guestRoot, config.outputRoot,
    path.win32.join(guestBase, 'p2-fourteenth-network-precheck-20261120-14')]);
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
      queryPinSha256:sourceBytePins['query-pin.cs'], nativeEntrySha256:sourceBytePins['native-entry.ps1'],
      recorderCommit, manifestSha256, thirteenthManifestSha256, thirteenthArchiveFiles, thirteenthArchiveSha256, vmActions:0}));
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
  assert.equal(cleanup.task, 'WB08-P2-FOURTEENTH-NETWORK-20261120-14');
  assert.equal(cleanup.remaining, false);
  assert.equal(cleanup.forceUsed, false);
  assert.equal(cleanup.productStarts, 0);
  assert.equal(cleanup.uiaSamples, 0);
  assert.equal(pin(path.join(netRoot, 'task.xml')), cleanup.xmlSha256);
  assert.equal(network.run, run);
  assert.equal(network.kind, 'WB08_P2_FOURTEENTH_NETWORK_PREREQUISITE');
  assert.equal(network.status, 'P2_FOURTEENTH_OFFLINE_CONTEXT_PASS');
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
    ...result, guestRoot, outputRoot, protectionPaths, flatEvidenceFiles: 10, recorderCommit,
    networkSha256: pin(path.join(netRoot, 'network-result.json')),
    sourcePins: sources.map(({name, source}) => ({name, source: path.relative(process.cwd(), source), sha256: pin(source)})),
  }, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv[2]);
