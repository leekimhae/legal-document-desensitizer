import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { manifestSha256, networkPrograms, productCommit, zipSha256 } from '../../tools/wb08/c03/candidate.mjs';

const run = 'c03-c01-guest-s1-20261125';
const directory = new URL(`../../artifacts/WB-08/${run}/`, import.meta.url);
const bytes = name => readFileSync(new URL(name, directory));
const read = name => JSON.parse(bytes(name));
const sha = content => createHash('sha256').update(content).digest('hex');
const hash = /^[a-f0-9]{64}$/u;

test('station archive pins every original and excludes fixture content and live credentials', () => {
  const manifest = read('evidence-manifest.json');
  assert.equal(manifest.run, run);
  assert.equal(bytes('.gitattributes').toString('utf8').trim(), '*.json -text whitespace=cr-at-eol');
  const names = readdirSync(directory).filter(name => !['.gitattributes', 'evidence-manifest.json'].includes(name)).sort();
  assert.deepEqual(Object.keys(manifest.files).sort(), names);
  for (const name of names) {
    const content = bytes(name);
    assert.deepEqual(manifest.files[name], { bytes: content.length, sha256: sha(content) });
    assert.doesNotMatch(content.toString('utf8'), /@example\.invalid|TEST-SAFE-V[12]-|"(?:grantId|password|passphrase|original|safeV1|safeV2|recoveredMapping)"\s*:/iu);
  }
});

test('fresh guest identity, ordinary Windows session and original candidate bytes agree', () => {
  const identity = read('identity.json');
  const bridge = read('bridge-ready.json');
  const context = read('ordinary-context.json');
  const candidate = read('candidate.json');
  const fixed = JSON.parse(readFileSync(new URL('../../artifacts/WB-08/paddle-20261122-09/candidate.json', import.meta.url)));
  assert.equal(identity.run, run);
  assert.match(identity.id, /^[a-f0-9-]{36}$/u);
  assert.match(identity.root, /^[\x20-\x7e]+$/u);
  assert.match(identity.c03Run, /合成案件$/u);
  assert.deepEqual([identity.maxOrdinaryDispatches, identity.maxSmokeStarts, identity.maxInteractiveStarts], [1, 1, 0]);
  assert.equal(bridge.state, 'READY');
  assert.equal(bridge.credentialSaved, false);
  assert.deepEqual([context.machine, context.account, context.session, context.elevated, context.integrityRid],
    [identity.machine, identity.account, 1, false, 8192]);
  assert.deepEqual(context.candidateProcesses, []);
  assert.deepEqual(context.network, [{ Name: 'Ethernet0', Status: 'Up' }]);
  assert.deepEqual([candidate.productCommit, candidate.zipSha256, candidate.manifestSha256, candidate.zipBytes],
    [productCommit, zipSha256, manifestSha256, fixed.bytes]);
  assert.equal(candidate.pins.length, 15);
  assert.deepEqual(candidate.pins, fixed.pins);
  assert.deepEqual(candidate.networkPrograms.map(row => row.path), networkPrograms);
  for (const program of candidate.networkPrograms) {
    assert.match(program.sha256, hash);
    assert.ok(program.bytes > 0);
  }
});

test('environment and read-only firewall receipts carry only observed claims', () => {
  const identity = read('identity.json');
  const candidate = read('candidate.json');
  const environment = read('environment.json');
  const firewall = read('firewall-inspect.json');
  assert.equal(environment.machine, identity.machine);
  assert.deepEqual(environment.os, { edition: 'EnterpriseEval', release: '26H2', build: '26300.9974', architecture: 'AMD64' });
  assert.deepEqual([environment.execution.account, environment.execution.integrityRid, environment.execution.elevated,
    environment.execution.ordinarySession], [identity.account, 8192, false, true]);
  assert.equal(environment.paths.installRoot, candidate.install);
  assert.equal(environment.paths.caseRoot, `${identity.c03Run}\\case`);
  assert.equal(environment.paths.fresh, true);
  assert.equal(environment.paths.isolation, 'PATHS_CHECKED_LAUNCH_UNOBSERVED');
  assert.equal(environment.development.scope, 'COMMAND_LOOKUP_AND_UNINSTALL_REGISTRY');
  assert.equal(environment.development.status, 'DEVELOPMENT_DEPENDENCIES_OBSERVED');
  assert.equal(environment.development.registryComplete, true);
  assert.ok(environment.development.installed.some(row => row.name === 'Python 3.10.11 (64-bit)'));
  assert.deepEqual(environment.development.commands.map(command => [command.name, command.kind]),
    [['python.exe', 'APP_EXECUTION_ALIAS'], ['python3.exe', 'APP_EXECUTION_ALIAS']]);
  assert.equal(firewall.actualNetwork.status, 'NETWORK_UNVERIFIED');
  assert.equal(firewall.exitCode, 0);
  assert.equal(firewall.operation, 'Inspect');
  assert.equal(firewall.plan.runId, identity.id);
  assert.equal(firewall.plan.installRoot, candidate.install);
  assert.equal(firewall.configuration.status, 'RULES_ABSENT');
  assert.deepEqual(firewall.configuration.stores, { PersistentStore: [], ActiveStore: [] });
  assert.deepEqual(firewall.configuration.attempted, []);
  assert.deepEqual(firewall.plan.specs.map(row => ({ path: row.relativePath, bytes: row.bytes, sha256: row.sha256 })),
    candidate.networkPrograms);
});

test('Main smoke is closed and B07 stays unverified pending manual V1 and V2', () => {
  const identity = read('identity.json');
  const execution = read('ordinary-result.json');
  const smoke = read('smoke.json');
  const handoff = read('handoff.json');
  assert.equal(execution.status, 'OBSERVED');
  assert.equal(execution.smokeExitCode, 0);
  assert.deepEqual([execution.main.account, execution.main.session, execution.main.transport], [identity.account, 1, 'INHERITED_PIPE']);
  assert.equal(execution.main.executable, `${identity.install}\\runtime\\electron\\electron.exe`);
  assert.deepEqual(execution.smokeIsolatedRootsPresent, ['profile','local','roaming','temp']);
  assert.equal(smoke.status, 'MAIN_BRIDGE_ONLY');
  assert.equal(smoke.appExit, 'CLOSED');
  assert.equal(smoke.candidate.zipSha256, zipSha256);
  assert.match(smoke.reply.requestId, /^[a-f0-9-]{36}$/u);
  assert.deepEqual([smoke.reply.action, smoke.reply.ok, smoke.reply.code, smoke.reply.uiObservation],
    ['release.status', false, 'WORKSPACE_CONFLICT', 'BEFORE_AND_AFTER']);
  assert.equal(handoff.b07, 'BACKEND_UNVERIFIED');
  assert.equal(handoff.starts, 0);
  assert.equal(handoff.materialCount, 1);
  assert.equal(handoff.publishParent, `${identity.b07Handoff}\\case`);
  for (const label of ['fixtureSha256','materialSha256','launchSha256']) assert.match(handoff[label], hash);
});

test('task removal and candidate exit have independent readback and protection matches', () => {
  const identity = read('identity.json');
  const before = read('guest-before.json');
  const after = read('guest-after.json');
  const cleanup = read('cleanup.json');
  const binding = read('task-binding.json');
  const final = read('final-readback.json');
  const comparison = read('protection-comparison.json');
  assert.equal(before.machine, identity.machine);
  assert.equal(after.machine, identity.machine);
  assert.equal(cleanup.task, identity.task);
  assert.equal(cleanup.argumentSha256, binding.argumentSha256);
  assert.deepEqual([cleanup.remaining, cleanup.forceUsed, cleanup.lastTaskResult], [false, false, 0]);
  for (const receipt of [before, after]) {
    assert.equal(receipt.status, 'OBSERVED');
    assert.equal(receipt.remaining, false);
    assert.deepEqual(receipt.relatedTasks, []);
    assert.deepEqual(receipt.candidateProcesses, []);
  }
  assert.ok(Date.parse(after.utc) > Date.parse(before.utc));
  assert.ok(Date.parse(final.utc) > Date.parse(after.utc));
  assert.deepEqual([final.run, final.machine, final.task, final.remaining], [run, identity.machine, identity.task, false]);
  assert.deepEqual(final.relatedTasks, []);
  assert.deepEqual(final.candidateProcesses, []);
  assert.deepEqual(before.protection, after.protection);
  assert.deepEqual(bytes('host-before.json'), bytes('host-after.json'));
  assert.deepEqual(comparison, { run, host: 'MATCH', guest: 'MATCH', hostBefore: sha(bytes('host-before.json')),
    hostAfter: sha(bytes('host-after.json')), guestBefore: before.protection.sha256, guestAfter: after.protection.sha256 });
});
