import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {
  run, guestRoot, outputRoot, protectedRoots, recorderDefaults, required,
  writeDiagnostic, digest, assertFlatEvidencePins,
} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const previousRun = 'artifacts/WB-08/p2-ninth-20261119/p2-readiness-diag-20261119-09/tools';
const recorderSha256 = 'd714b3a46815b3e8987b76c8634e64501211e7f0aaaa8991b50b008569498682';
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const pin = p => digest(fs.readFileSync(p));
const localTools = ['diagnose.ps1', 'driver.mjs', 'prepare.mjs', 'transport.mjs'];
const p1 = path.join(previousRun, 'readiness.ps1');
assert.equal(pin(p1), '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
const previousManifest = read(path.join(previousRun, 'manifest.json'));
assert.equal(previousManifest.run, 'p2-readiness-diag-20261119-09');
assert.equal(previousManifest.files.find(f => f.name === 'recorder.ps1').sha256, recorderSha256);
assert.equal(pin('tools/wb08/p2-recorder/recorder.ps1'), recorderSha256);
assert.equal(pin(path.join(previousRun, 'manifest.json')), 'ebd7a8fbfeebafdcfef899610b86203dc3d31cf3c657c916709e987810b54510');
assert.equal(pin(path.join(previousRun, 'config.json')), previousManifest.files.find(f => f.name === 'config.json').sha256);
const sources = required.filter(name => name !== 'config.json').map(name => {
  if (name === 'readiness.ps1') return {name, source: p1};
  if (localTools.includes(name)) return {name, source: path.join(root, 'local-tools', name)};
  const source = path.join(previousRun, name);
  const expected = previousManifest.files.find(f => f.name === name).sha256;
  assert.equal(pin(source), expected, source);
  return {name, source};
});

const config = read(path.join(previousRun, 'config.json'));
assert.deepEqual(protectedRoots.slice(0, -4), config.protection.additionalRoots);
assert.equal(protectedRoots.length, 32);
if (process.argv[2] === 'audit-inputs') {
  console.log(JSON.stringify({run, sources: sources.length, protectedRoots: protectedRoots.length, p1Sha256: pin(p1)}));
} else {
  assert.equal(process.argv[2], 'build');
  const authorization = read(path.join(root, 'authorization.json'));
  assert.equal(authorization.run, run);
  assert.equal(authorization.vmwareCable.disconnected, true);
  assert.ok(['USER_CONFIRMED_THIS_TURN', 'VMWARE_DEVICE_MENU'].includes(authorization.vmwareCable.source));
  assert.equal(authorization.maxStarts, 1);
  assert.equal(authorization.maxSamples, 1);
  const netRoot = path.join(root, 'network-prerequisite');
  const network = read(path.join(netRoot, 'network-result.json'));
  const cleanup = read(path.join(netRoot, 'cleanup.json'));
  assert.equal(cleanup.task, 'WB08-P2-TENTH-NETWORK-20261119-10');
  assert.equal(cleanup.remaining, false);
  assert.equal(cleanup.forceUsed, false);
  assert.equal(pin(path.join(netRoot, 'task.xml')), cleanup.xmlSha256);
  assert.equal(network.run, run);
  assert.equal(network.status, 'P2_TENTH_OFFLINE_CONTEXT_PASS');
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
  Object.assign(config, {run, guestRoot, outputRoot, recorder: {...recorderDefaults}});
  config.protection.additionalRoots = [...protectedRoots];
  const target = path.join(root, run);
  assert.equal(fs.existsSync(target), false);
  const result = writeDiagnostic({root: path.join(target, 'tools'), config, sources});
  fs.writeFileSync(path.join(root, 'deployment-binding.json'), JSON.stringify({
    ...result, guestRoot, outputRoot, protectionPaths: 885, flatEvidenceFiles: 10,
    networkSha256: pin(path.join(netRoot, 'network-result.json')),
    sourcePins: sources.map(({name, source}) => ({name, source: path.relative(process.cwd(), source), sha256: pin(source)})),
  }, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result));
}
