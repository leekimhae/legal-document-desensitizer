import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { win32 } from 'node:path';
import test from 'node:test';

const archive = new URL('../../artifacts/WB-08/c01-b07-guest-v6-prep-20261126/', import.meta.url);
const wb08 = new URL('../../artifacts/WB-08/', import.meta.url);
const probe = new URL('../../tools/wb08/b07-probe/', import.meta.url);
const pdf = new URL('../fixtures/WB-04/synthetic-small-scan.pdf', import.meta.url);
const root = 'C:\\WB08B07v6';
const command = `cmd.exe /d /c ${win32.join(root, 'run-b07-v6.cmd')}`;
const candidatePath = 'paddle-20261122-09/candidate.json';
const zip = {
  bytes: 553912983,
  sha256: '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30',
};
const scan = {
  bytes: 46383,
  sha256: '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828',
};
const b07 = 'BACKEND_UNVERIFIED';
const network = [{ Name: 'Ethernet0', Status: 'Disconnected' }];
const protectionKeys = ['protection', 'network', 'v2Handoff', 'v3Handoff', 'v4Handoff', 'v5Handoff', 'historicalTasks'];
const readBytes = (name, base = archive) => readFile(new URL(name, base));
const readJson = async (name, base) => JSON.parse(await readBytes(name, base));
const pin = bytes => ({ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });

test('v6 shallow ASCII handoff contains the exact launcher, activation guard, tools, and Candidate 09 binding', async () => {
  const handoff = await readJson('handoff.json');
  assert.equal(handoff.root, root);
  assert.match(root, /^[\x20-\x7e]+$/u);
  assert.equal(handoff.rootLength, root.length);
  assert.ok(handoff.rootLength <= 24);
  assert.equal(handoff.runRoot, win32.join(root, 'b07-interactive'));
  assert.equal(handoff.runRootLength, handoff.runRoot.length);
  assert.ok(handoff.runRootLength <= 40);
  assert.equal(handoff.command, command);
  assert.equal(handoff.formalStarts, 0);
  assert.equal(handoff.b07, b07);

  const files = ['run-b07-v2.ps1', 'b07-v6-messages.json', 'v1-ready.mjs', 'run.mjs',
    'evidence.mjs', 'renderer.mjs', 'pipe.mjs', 'signals.mjs'];
  const required = new Map(await Promise.all(files.map(async name => [
    // v6 handoff receipts pin v6 bytes, not the explicitly upgraded v7 G3 TTL tool.
    `tools/wb08/b07-probe/${name}`, pin(Buffer.from((['run.mjs', 'evidence.mjs', 'renderer.mjs'].includes(name)
      ? execFileSync('git', ['show', `56858c8a:tools/wb08/b07-probe/${name}`])
      : await readBytes(name, probe)).toString().replaceAll('\r\n', '\n'))),
  ])));
  const cmdBytes = await readBytes('run-b07-v6.cmd', probe);
  required.set('run-b07-v6.cmd', pin(Buffer.from(cmdBytes.toString().replace(/\r?\n/gu, '\r\n'))));
  const bindingBytes = await readBytes(candidatePath, wb08);
  required.set(`artifacts/WB-08/${candidatePath}`, pin(Buffer.from(bindingBytes.toString().replaceAll('\r\n', '\n'))));
  required.set('fixture/synthetic-small-scan.pdf', scan);
  for (const [name, expected] of required) {
    const rows = handoff.pins.filter(row => row.name === name);
    assert.deepEqual(rows, [{ name, ...expected }]);
  }
  assert.equal(handoff.pins.length, required.size + 1);
  assert.ok(handoff.pins.some(row => row.name === 'runtime.json'));
  assert.equal(handoff.archive, String.raw`C:\Users\Public\Documents\WB08-Acceptance\paddle-20261122-09-deployment\PaddleOCR-offline-20261122-09.zip`);
  assert.deepEqual(handoff.zip, zip);
  assert.equal(handoff.archiveAccess, 'READ_ONLY');
  const candidate = await readJson(candidatePath, wb08);
  const electron = candidate.pins.find(row => row.path === 'runtime/electron/electron.exe');
  assert.deepEqual(handoff.bootstrap, {
    path: win32.join(root, 'bootstrap', 'CaseRedactor-Paddle', electron.path.replaceAll('/', '\\')),
    version: '44.1.1', bytes: electron.bytes, sha256: electron.sha256,
  });
});

test('v6 ordinary-session fixture has two import files, the exact PDF pin, and a passed pre-smoke validator', async () => {
  const { execution } = await readJson('smoke-readback.json');
  assert.equal(execution.account, 'DESKTOP-NTBK127\\小李');
  assert.equal(execution.session, 1);
  assert.equal(execution.integrityRid, 8192);
  assert.equal(execution.elevated, false);
  const fixture = execution.fixture;
  assert.deepEqual(Object.keys(fixture).sort(), ['bom', 'encoding', 'fields', 'files', 'importCount']);
  assert.deepEqual(fixture.fields, ['original', 'safeV1', 'safeV2']);
  assert.equal(fixture.encoding, 'UTF-8');
  assert.equal(fixture.bom, false);
  assert.equal(fixture.importCount, 2);
  assert.deepEqual(fixture.files.map(file => file.name), ['fixture.json', 'single.txt', 'synthetic-small-scan.pdf']);
  assert.deepEqual(pin(await readFile(pdf)), scan);
  assert.deepEqual(fixture.files[2], { name: 'synthetic-small-scan.pdf', ...scan });
  for (const file of fixture.files) {
    assert.deepEqual(Object.keys(file).sort(), ['bytes', 'name', 'sha256']);
    assert.ok(Number.isSafeInteger(file.bytes) && file.bytes >= 8);
    assert.match(file.sha256, /^[0-9a-f]{64}$/u);
  }
  assert.equal(execution.fixtureValidator.status, 'PASS');
  assert.equal(execution.fixtureValidator.exitCode, 0);
  const source = (await readBytes('run.mjs', probe)).toString().replaceAll('\r\n', '\n');
  const helper = source.match(/^async function checkFile\([\s\S]+?^\}/mu)?.[0];
  const gate = source.match(/^  let fixture;\n[\s\S]+?(?=^  const root = resolve\(directory\);)/mu)?.[0];
  assert.ok(helper && gate);
  const validator = `import { readFile } from 'node:fs/promises';
import { exact, requireFact } from 'file:///C:/WB08B07v6/tools/wb08/b07-probe/evidence.mjs';
${helper}
const fixturePath = process.argv[2];
requireFact(typeof fixturePath === 'string', 'FIXTURE');
${gate}
`;
  assert.equal(execution.fixtureValidator.sha256, pin(Buffer.from(validator)).sha256);
  assert.ok(Date.parse(execution.fixtureValidator.checkedUtc) <= Date.parse(execution.smokeStartedUtc));
});

test('single guest smoke closes Candidate 09 and independent readback confirms cleanup', async () => {
  const { bridge, preflight, dispatches, execution, probe: result, cleanup, outputBytes, b07: status } =
    await readJson('smoke-readback.json');
  assert.equal(bridge.state, 'READY');
  assert.equal(preflight.machine, 'DESKTOP-NTBK127');
  assert.equal(preflight.root, root);
  assert.equal(preflight.rootExists, false);
  assert.equal(preflight.candidateProcessCount, 0);
  assert.deepEqual(preflight.network, network);
  assert.deepEqual(dispatches, { smoke: 1, formal: 0 });
  assert.equal(execution.smokeCommand, `${command} --smoke`);
  assert.equal(execution.status, 'OBSERVED');
  assert.equal(execution.commandExitCode, 0);
  assert.equal(execution.probeExitCode, 0);
  assert.deepEqual(execution.zip, zip);
  assert.equal(result.status, 'MAIN_BRIDGE_ONLY');
  assert.equal(result.appExit, 'CLOSED');
  assert.equal(result.reply.action, 'release.status');
  assert.equal(result.reply.ok, false);
  assert.equal(result.reply.code, 'WORKSPACE_CONFLICT');
  assert.equal(result.reply.uiObservation, 'BEFORE_AND_AFTER');
  assert.equal(result.candidate.zipSha256, zip.sha256);
  const binding = await readJson(candidatePath, wb08);
  assert.equal(result.candidate.productCommit, binding.productCommit);
  assert.equal(result.candidate.payloadManifestSha256, binding.payloadManifestSha256);
  assert.equal(status, b07);
  assert.equal(outputBytes['stderr.log'].bytes, 0);
  assert.deepEqual(outputBytes, execution.files);
  assert.equal(cleanup.lastTaskResult, 0);
  assert.equal(cleanup.logonType, 'Interactive');
  assert.equal(cleanup.runLevel, 'Limited');
  assert.equal(cleanup.remaining, false);

  const final = await readJson('final-readback.json');
  assert.equal(final.machine, 'DESKTOP-NTBK127');
  assert.equal(final.task, cleanup.task);
  for (const key of ['remaining', 'interactiveStarted', 'signalDirectoryExists', 'interactiveRunExists']) {
    assert.equal(final[key], false, key);
  }
  assert.equal(final.smokeDispatched, true);
  assert.equal(final.transportScratch.remaining, false);
  assert.equal(final.candidateProcessCount, 0);
  assert.deepEqual(final.candidateProcesses, []);
  assert.deepEqual(final.relatedTasks, []);
  assert.deepEqual(final.network, network);
  assert.deepEqual(final.preExistingTasks, preflight.preExistingTasks);
  assert.equal(final.preExistingTasks.length, 19);
  assert.equal(new Set(final.preExistingTasks.map(row => row.TaskName)).size, 19);
  assert.ok(final.preExistingTasks.every(row => row.state === 'Ready'));
  assert.deepEqual(final.historicalTaskDefinitions, preflight.historicalTaskDefinitions);
  assert.deepEqual(final.historicalTaskDefinitions.map(row => row.task), final.preExistingTasks.map(row => row.TaskName));
  assert.ok(final.historicalTaskDefinitions.every(row => /^[0-9a-f]{64}$/u.test(row.sha256)));
});

test('the host and guest protection receipts match across the deployment', async () => {
  const [hostBefore, hostAfter, guestBefore, guestAfter, comparison, final, namedBefore, namedAfter] = await Promise.all([
    readJson('host-before.json'), readJson('host-after.json'), readJson('guest-before.json'),
    readJson('guest-after.json'), readJson('protection-comparison.json'), readJson('final-readback.json'),
    readJson('named-archives-before.json'), readJson('named-archives-after.json'),
  ]);
  assert.deepEqual(hostAfter, hostBefore);
  assert.deepEqual(hostAfter.packagePin, zip);
  assert.deepEqual(guestBefore.protection.zip, zip);
  assert.equal(guestBefore.status, 'OBSERVED');
  assert.equal(guestAfter.status, 'OBSERVED');
  assert.deepEqual(guestBefore.candidateProcesses, []);
  assert.deepEqual(guestAfter.candidateProcesses, []);
  assert.equal(guestBefore.protection.releases, 7);
  assert.equal(guestBefore.protection.cases, 49);
  assert.equal(guestBefore.protection.historicDirectories, 197);
  assert.equal(guestBefore.protection.historicFiles, 904);
  assert.equal(guestBefore.protection.historicTrees, 193);
  assert.match(guestBefore.protection.oldStation.root.path, /tool-checks\\c03-c01-guest-s1-20261125$/u);
  assert.equal(guestBefore.protection.oldStation.algorithm, 'WB08-FILE-CONTENT-TREE-V1');
  assert.deepEqual(guestBefore.historicalTasks, final.preExistingTasks);
  assert.deepEqual(guestBefore.network, network);
  for (const key of protectionKeys) assert.deepEqual(guestAfter[key], guestBefore[key], key);
  assert.equal(comparison.host, 'MATCH');
  assert.equal(comparison.guest, 'MATCH');
  assert.deepEqual(comparison.guestFields, protectionKeys);
  assert.equal(comparison.historicalTasks, 'MATCH');
  assert.equal(comparison.namedArchives, 'MATCH');
  assert.equal(comparison.observedUtc.guestBefore, guestBefore.utc);
  assert.equal(comparison.observedUtc.guestAfter, guestAfter.utc);
  assert.ok(Date.parse(comparison.observedUtc.hostBefore) < Date.parse(comparison.observedUtc.hostAfter));
  assert.deepEqual(namedAfter, namedBefore);
  assert.equal(namedBefore.status, 'OBSERVED');
  assert.deepEqual(namedBefore.archives.slice(0, 3).map(row => row.path), [
    'C:\\WB08独立验收-R4-20261113', 'C:\\WB08独立验收-20261113', 'C:\\PaddleManual-20261115',
  ]);
  assert.ok(namedBefore.archives.slice(0, 3).every(row => row.exists));
  for (const row of namedBefore.archives.filter(row => row.exists)) {
    assert.equal(row.tree.algorithm, 'WB08-FILE-CONTENT-TREE-V1');
    assert.match(row.tree.treeSha256, /^[0-9a-f]{64}$/u);
  }
  assert.ok(Date.parse(guestBefore.utc) < Date.parse(guestAfter.utc));
});

test('v6 archived receipts bind their original bytes and omit fixture values', async () => {
  const files = (await readdir(archive)).sort();
  const manifest = await readJson('evidence-manifest.json');
  assert.deepEqual(files, ['.gitattributes', 'evidence-manifest.json', ...Object.keys(manifest.files)].sort());
  for (const [name, expected] of Object.entries(manifest.files)) {
    const bytes = await readBytes(name);
    assert.deepEqual(pin(bytes), expected, name);
    assert.doesNotMatch(bytes.toString('utf8'), /@example\.test|【[^【】\n\u2028\u2029]{1,20}\d{1,6}】/u, name);
  }
});
