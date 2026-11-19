import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {
  run, guestRoot, outputRoot, protectedRoots, recorderDefaults, required,
  diagnosticInputs, writeDiagnostic, digest, assertFlatEvidencePins, sourceBytePins, snapshotTrees,
} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const twelfth = path.resolve(root, '../p2-twelfth-20261119');
const twelfthRun = 'p2-readiness-diag-20261119-12';
const previousTools = path.join(twelfth, twelfthRun, 'tools');
const recorderRoot = path.resolve(root, '../../../tools/wb08/p2-recorder');
const recorderCommit = '4b2848b05a83c6e992fabaae12911f0b9d4ef3bb';
const twelfthManifestSha256 = 'f48f348047619757d7edcc05c129d4f9736c26d945749e41ccbd3a84cfbe3db3';
const twelfthArchiveFiles = 105;
const twelfthArchiveSha256 = 'de34adf4e921dfc56a2ac86af1afe026870518b24cbf3016630df1ab8863c40e';
const twelfthCloseoutPins = {
  'manual-close-confirmation.json': '63cba035ea3a7c6bd1cf017531fa5e2136424362aba0f2b9f2cf3ef04e7ab644',
  [twelfthRun + '/received/task.xml']: '23d49dde50b669c4e7286b9ca4a4d7a2272f2e92c32d53b088711b7df5fa589a',
  [twelfthRun + '/received/completed-task-cleanup.json']: 'e82a1cab8f93d7cdabe2226867be9b88577b94fbdc2b7c52e3d848ed8c3437dc',
  [twelfthRun + '/tools/manifest.json']: twelfthManifestSha256,
};
const exitPins = {
  '01': {
    'received/result.json': '544337f7ac2210019241962c396888555e9185a1bdf0a008ba7c10e7c60c43f1',
    'received/measurement.claim.json': 'ed455c29d443efc42fef2be575e88338fdfbfaf539f9743ddc8b0193916d8e8d',
    'received/cleanup.json': 'e0a35aa8a4fb4c3e0ce5b57d0559ab29452263d4dd5ec7b2d19012deac6a4cf2',
    'received/task.xml': '539d1a6eff8abab7e6b8c23c1d6d8d14d2096341562741da97292159e43b674e',
    'tools/manifest.json': 'e94720ad8b2e058a30c721ff34598c8e1dee395c532820c63eaf57ef3781ef94',
  },
  '02': {
    'received/result.json': '00350378a8618a6ba89f4f80108dc98d50530c9313302b9751c13e58b1704190',
    'received/measurement.claim.json': 'ad8749ce93f7f7f0016b026a4f36eb2cbcc505eb667aeff060d88efc59425002',
    'received/cleanup.json': '3ab5477c7b00ab999d5370e3c190d4585a543a0b8541daf1465ff1bdfc1388d2',
    'received/task.xml': '9b7169ca31c0f8f5496a97dc54d3d0bc87df6ee36148306b83b35ac53a6c6898',
    'tools/manifest.json': '3ca530a7a4b757f451b4d6789c25c84de95a98d8340be81adc14a4238df93905',
  },
  '03': {
    'received/result.json': '62d13c4ec6d37b0c290591cfbce1383864692511aaa8dec6a1de97c02708c651',
    'received/measurement.claim.json': '42202a3ed431254a3f52ec4014da69d3225a3a33257ec7f698b3a4fdefc251c0',
    'received/cleanup.json': 'dc42898852f72575861727b5b674eeede60b962261986ce47c36032c178ad6a7',
    'received/task.xml': 'b116456eb72ba8c124507b7d11499c219659608718d1a996fb6e005ac36004a7',
    'tools/manifest.json': '3de93df88cd4c71b415b45b62c7b4d095b36ea71a1ce9a77a2debf1db8a093e2',
  },
};
const exitManifestSha256 = Object.fromEntries(Object.entries(exitPins).map(([id, pins]) => [
  id, pins['tools/manifest.json'],
]));
const read = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
const pin = filename => {
  const stat = fs.lstatSync(filename);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), filename);
  return digest(fs.readFileSync(filename));
};
const localTools = ['diagnose.ps1', 'driver.mjs', 'prepare.mjs', 'transport.mjs'];
const patchedTools = ['recorder.ps1', 'runner.ps1', 'provider.ps1', 'query-pin.cs'];
const exitRuns = Object.keys(exitPins).map(id => 'p2-exit-measurement-20261119-' + id);

function archivePins(directory) {
  return new Map(snapshotTrees([directory]).files.map(({path: file, sha256}) => [
    path.relative(directory, file).split(path.sep).join('/'), sha256,
  ]));
}

function auditArchives() {
  const byName = archivePins(twelfth);
  for (const [name, sha256] of Object.entries(twelfthCloseoutPins)) {
    assert.equal(byName.get(name), sha256, 'P2_TWELFTH_CLOSEOUT_PIN ' + name);
  }
  // Pin archive bytes and relative names without depending on checkout location or timestamps.
  const rows = [...byName.keys()].sort().map(name => [name, byName.get(name)]);
  assert.equal(rows.length, twelfthArchiveFiles, 'P2_TWELFTH_ARCHIVE_COUNT');
  assert.equal(digest(JSON.stringify(rows)), twelfthArchiveSha256, 'P2_TWELFTH_ARCHIVE_PIN');
  for (const [id, pins] of Object.entries(exitPins)) {
    const exitRun = 'p2-exit-measurement-20261119-' + id;
    const archived = archivePins(path.resolve(root, '..', exitRun));
    for (const [name, sha256] of Object.entries(pins)) {
      assert.equal(archived.get(name), sha256, 'P2_EXIT_ARCHIVE_PIN ' + exitRun + '/' + name);
    }
  }
}

export function auditInputs() {
  auditArchives();
  const previousManifest = read(path.join(previousTools, 'manifest.json'));
  assert.equal(previousManifest.run, twelfthRun);
  const previousPin = name => previousManifest.files.find(row => row.name === name).sha256;
  const configPath = path.join(previousTools, 'config.json');
  assert.equal(pin(configPath), previousPin('config.json'), configPath);
  const config = read(configPath);
  assert.equal(config.run, twelfthRun);
  const guestBase = path.win32.dirname(guestRoot);
  assert.equal(config.protection.additionalRoots.length, 40);
  assert.deepEqual(protectedRoots.slice(0, 40), config.protection.additionalRoots);
  assert.deepEqual(protectedRoots.slice(40), [config.guestRoot, config.outputRoot,
    ...exitRuns.map(name => path.win32.join(guestBase, name)),
    path.win32.join(guestBase, 'p2-thirteenth-network-precheck-20261119-13')]);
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
      queryPinSha256:sourceBytePins['query-pin.cs'], recorderCommit, manifestSha256,
      twelfthManifestSha256, twelfthArchiveFiles, twelfthArchiveSha256, exitManifestSha256, vmActions:0}));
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
  assert.equal(cleanup.task, 'WB08-P2-THIRTEENTH-NETWORK-20261119-13');
  assert.equal(cleanup.remaining, false);
  assert.equal(cleanup.forceUsed, false);
  assert.equal(cleanup.productStarts, 0);
  assert.equal(cleanup.uiaSamples, 0);
  assert.equal(pin(path.join(netRoot, 'task.xml')), cleanup.xmlSha256);
  assert.equal(network.run, run);
  assert.equal(network.kind, 'WB08_P2_THIRTEENTH_NETWORK_PREREQUISITE');
  assert.equal(network.status, 'P2_THIRTEENTH_OFFLINE_CONTEXT_PASS');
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
