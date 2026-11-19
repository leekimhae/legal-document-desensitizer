import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {
  run, guestRoot, outputRoot, protectedRoots, recorderDefaults, required,
  diagnosticInputs, writeDiagnostic, digest, assertFlatEvidencePins, sourceBytePins,
} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const tenth = path.resolve(root, '../p2-tenth-20261119');
const tenthRun = 'p2-readiness-diag-20261119-10';
const previousRun = path.join(tenth, tenthRun, 'tools');
const snapshot = path.resolve(root, '../p2-snapshot-measurement-20261119-03');
const recorderRoot = path.resolve(root, '../../../tools/wb08/p2-recorder');
const recorderCommit = '71b6f7bb7e692778ea913ed0da370ed1b77e9d6d';
const tenthManifestSha256 = '3cf6c6ca970b7026e86235157e97216da7eb0d861641930f91dff598775c7713';
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const pin = p => {
  const stat = fs.lstatSync(p);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), p);
  return digest(fs.readFileSync(p));
};
const localTools = ['diagnose.ps1', 'driver.mjs', 'prepare.mjs', 'transport.mjs'];
function auditArchive(directory, pins) {
  for (const [file, expected] of Object.entries(pins)) {
    const source = path.join(directory, file);
    assert.equal(pin(source), expected, source);
  }
}

export function auditInputs() {
  auditArchive(tenth, {
    'result-verification.json':'8997ed301317cbb6e8faf787a7658639bf9d6055e93049585c1da1ef36c1470d',
    'deployment-binding.json':'9606db8ce125ed1b1f0f7cbb5928655538107c359354490d90db64e17563d7e2',
    'host-before.json':'2ca15f41498610f289f3f3f7a4a6262183da90971117f7ab9f64dcd02d9f168e',
    'host-after.json':'a9637e791f38aa75fc644c92eecf7488967163714818fab326211b6bf2fdbc51',
  });
  auditArchive(path.join(tenth, tenthRun, 'received'), {
    'after.json':'4fba7c48d4a2f6d841e9faf8a24aede6fc0da8bbe61158b0473437c23968baaf',
    'before.json':'42a90475e77c3d35e75c8d74d5ccddcb68ff6a584fcad924927785f072a762cc',
    'close-proof.json':'d65e73a659f6d651ecf0afed093aca5fa14081cec1d3d58cf4337cae3654b163',
    'completed-task-cleanup.json':'d91c50b92d0aa0117707fa748d09daa39bd3536f50e12eeed3189b455d9d23cf',
    'recorder-report.json':'6e7b80ffe3df0686e4cb627df31c677ac4ba8612087fe34384481048dfae4aaf',
    'result.json':'a612ad9d33f820c9727026c6d75cbc1f9d524c585ab372016dca469bffdf0857',
    'return-inventory-04c1b8aa-5002-421e-9165-8fadcc5165b7.json':'86c4b883a697ee5329b49fd1978306e01d1b28c33ff6183b6719e6a99d7007b9',
    'start.claim.json':'6929b3cab83a6f941cfff1fb7e26a024cf9cd67f0dc3f8e25e5ff81fb1b3af93',
    'start.stderr.txt':'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'start.stdout.txt':'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'task.xml':'3b643a486e3a89f72888fddfbe0f4db79b92e02e3b8e87e2ea717415d82d1470',
  });
  auditArchive(snapshot, {
    'tools/manifest.json':'9994ff3623123514442d9407370631d98462dfb0ccc7ff1fd61f2839c57d1c98',
    'authorization.json':'00a1b913243fc91073ff3b3b10ccf204e69b4715ec0b6121a52f448a31592133',
    'stage.claim.json':'061f37128bb6facfa182c716cbe918280c34c0d0ec68500d45034ffce9d0f37b',
    'dispatch.claim.json':'19c4681e760aa929c7aca4ee99f4f7af12c51bac8ced49ee3b4218c06057466f',
    'received/result.json':'ea20bbb641a32808b312475da5095aeeee28a5e0e1f9047df469db8a95efea2a',
    'received/measurement.claim.json':'84b1ef1efd35c57deba426171538376ea096291735003138aa655e71f2244aa3',
    'received/return-inventory-dda3e447-aaf1-4968-b7fa-79c8ebe00fa4.json':'a8571bd6d10dfb7dbdc5e61e2b76df8e55d88833b81806364feec51eb7bf3a68',
    'received/task.xml':'d9ffda73c1193ce1cd36a598b68a18aa6bc8bd0dc630a58a16e4dee64f8caa4a',
    'received/cleanup.json':'4c04f47add99c3cdb5f276463f5f5830ae45e862677eaf2d0d2b23e6aa0b0c93',
  });
  const previousManifestPath = path.join(previousRun, 'manifest.json');
  assert.equal(pin(previousManifestPath), tenthManifestSha256);
  const previousManifest = read(previousManifestPath);
  assert.equal(previousManifest.run, tenthRun);
  const patchedManifest = read(path.join(snapshot, 'tools/manifest.json'));
  for (const name of ['recorder.ps1', 'runner.ps1']) {
    assert.equal(patchedManifest.files.find(row => row.name === name).sha256, sourceBytePins[name]);
  }
  const configPath = path.join(previousRun, 'config.json');
  assert.equal(pin(configPath), previousManifest.files.find(row => row.name === 'config.json').sha256);
  const config = read(configPath);
  assert.deepEqual(protectedRoots.slice(0, -5), config.protection.additionalRoots);
  assert.equal(protectedRoots.length, 37);
  assertFlatEvidencePins(config.protection.flatEvidenceFiles);
  Object.assign(config, {run, guestRoot, outputRoot, recorder: {...recorderDefaults}});
  config.protection.additionalRoots = [...protectedRoots];
  const sources = required.filter(name => name !== 'config.json').map(name => {
    if (localTools.includes(name)) return {name, source: path.join(root, 'local-tools', name)};
    if (name === 'recorder.ps1' || name === 'runner.ps1') return {name, source: path.join(recorderRoot, name)};
    const source = path.join(previousRun, name);
    assert.equal(pin(source), previousManifest.files.find(row => row.name === name).sha256, source);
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
      runnerSha256:sourceBytePins['runner.ps1'], manifestSha256, tenthManifestSha256, vmActions:0}));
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
  assert.equal(cleanup.task, 'WB08-P2-ELEVENTH-NETWORK-20261119-11');
  assert.equal(cleanup.remaining, false);
  assert.equal(cleanup.forceUsed, false);
  assert.equal(cleanup.productStarts, 0);
  assert.equal(cleanup.uiaSamples, 0);
  assert.equal(pin(path.join(netRoot, 'task.xml')), cleanup.xmlSha256);
  assert.equal(network.run, run);
  assert.equal(network.kind, 'WB08_P2_ELEVENTH_NETWORK_PREREQUISITE');
  assert.equal(network.status, 'P2_ELEVENTH_OFFLINE_CONTEXT_PASS');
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
