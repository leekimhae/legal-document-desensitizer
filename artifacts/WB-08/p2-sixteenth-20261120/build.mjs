import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {
  run, guestRoot, outputRoot, protectedRoots, recorderDefaults, required, recorderCommit,
  diagnosticInputs, writeDiagnostic, digest, assertFlatEvidencePins, sourceBytePins, snapshotTrees,
} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const fifteenth = path.resolve(root, '../p2-fifteenth-20261120');
const fifteenthRun = 'p2-readiness-diag-20261120-15';
const previousTools = path.join(fifteenth, fifteenthRun, 'tools');
const recorderRoot = path.resolve(root, '../../../tools/wb08/p2-recorder');
const fifteenthManifestSha256 = '309bdc39846337e6af37d5a03eaf472f1b9ddca227968e4abd6b7488e6bbb8dd';
const fifteenthArchiveFiles = 103;
const fifteenthArchiveSha256 = 'fc54ab8ee51b84d4a13b0157da92a74e78dd04b4c53ea64e5224884940abdce2';
const fifteenthCloseoutPins = {
  'manual-close-confirmation.json': '1e65de5a42e52735880215ead79a668ff36bb06b0544a490d1336428ed0369db',
  [fifteenthRun + '/received/task.xml']: 'e4f998265621e14d0f71f5666bfcba88afa391c962600c827257b17ab2e1e41c',
  [fifteenthRun + '/received/completed-task-cleanup.json']: '1fecb9a2e4a4f14e011cbbd41c27ecae0ee7570193fa013842f9c2710ed2ab85',
  [fifteenthRun + '/received/result.json']: '99857386904d2c2a302715698a98e6e22a2c8f4e2fe776f62e1007e4a92a8737',
  [fifteenthRun + '/received/close-proof.json']: 'b38200276f4dc0273b7ac8fd746f9afbed6f1c7080fc1fe90e8b0cc8cc5593db',
  [fifteenthRun + '/tools/manifest.json']: fifteenthManifestSha256,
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
  const byName = archivePins(fifteenth);
  for (const [name, sha256] of Object.entries(fifteenthCloseoutPins)) {
    assert.equal(byName.get(name), sha256, 'P2_FIFTEENTH_CLOSEOUT_PIN ' + name);
  }
  // Pin archive bytes and relative names without depending on checkout location or timestamps.
  const rows = [...byName.keys()].sort().map(name => [name, byName.get(name)]);
  assert.equal(rows.length, fifteenthArchiveFiles, 'P2_FIFTEENTH_ARCHIVE_COUNT');
  assert.equal(digest(JSON.stringify(rows)), fifteenthArchiveSha256, 'P2_FIFTEENTH_ARCHIVE_PIN');
}

export function auditInputs() {
  auditArchives();
  const previousManifest = read(path.join(previousTools, 'manifest.json'));
  assert.equal(previousManifest.run, fifteenthRun);
  const previousPin = name => previousManifest.files.find(row => row.name === name).sha256;
  const configPath = path.join(previousTools, 'config.json');
  assert.equal(pin(configPath), previousPin('config.json'), configPath);
  const config = read(configPath);
  assert.equal(config.run, fifteenthRun);
  const guestBase = path.win32.dirname(guestRoot);
  assert.equal(config.protection.additionalRoots.length, 52);
  assert.deepEqual(protectedRoots.slice(0, 52), config.protection.additionalRoots);
  assert.deepEqual(protectedRoots.slice(52), [config.guestRoot, config.outputRoot,
    path.win32.join(guestBase, 'p2-sixteenth-network-precheck-20261120-16')]);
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
      recorderCommit, manifestSha256, fifteenthManifestSha256, fifteenthArchiveFiles, fifteenthArchiveSha256, vmActions:0}));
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
  assert.equal(cleanup.task, 'WB08-P2-SIXTEENTH-NETWORK-20261120-16');
  assert.equal(cleanup.remaining, false);
  assert.equal(cleanup.forceUsed, false);
  assert.equal(cleanup.productStarts, 0);
  assert.equal(cleanup.uiaSamples, 0);
  assert.equal(pin(path.join(netRoot, 'task.xml')), cleanup.xmlSha256);
  assert.equal(network.run, run);
  assert.equal(network.kind, 'WB08_P2_SIXTEENTH_NETWORK_PREREQUISITE');
  assert.equal(network.status, 'P2_SIXTEENTH_OFFLINE_CONTEXT_PASS');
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
