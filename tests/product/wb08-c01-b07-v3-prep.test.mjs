import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { win32 } from 'node:path';
import test from 'node:test';

const wb08 = new URL('../../artifacts/WB-08/', import.meta.url);
const archive = new URL('c01-b07-guest-v3-prep-20261125/', wb08);
const v2 = new URL('c01-b07-guest-v2-result-20261125/', wb08);
const tools = new URL('../../tools/wb08/b07-probe/', import.meta.url);
const bytesAt = (name, dir = archive) => readFile(new URL(name, dir));
const jsonAt = async (name, dir) => JSON.parse(await bytesAt(name, dir));
const pin = data => ({ bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });
const sha256 = /^[a-f0-9]{64}$/u;
const run = 'c01-b07-guest-v3-20261125';
const root = `C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\${run}`;
const command = `cmd.exe /d /c ${win32.join(root, 'run-b07-v3.cmd')}`;
const v3DeploymentCommit = '45333f769cafa31558698121ce35a62f40ebe218';

test('B07 v3 archives only byte-pinned receipts and binds the fresh handoff to Candidate 09', async () => {
  const [manifest, handoff, previous, binding] = await Promise.all([
    jsonAt('evidence-manifest.json'), jsonAt('handoff.json'),
    jsonAt('c01-b07-guest-v2-prep-20261125/ordinary-result.json', wb08), jsonAt('paddle-20261122-09/candidate.json', wb08),
  ]);
  const expected = ['.gitattributes', 'handoff.json', 'smoke-readback.json', 'guest-before.json', 'guest-after.json',
    'host-before.json', 'host-after.json', 'protection-comparison.json', 'final-readback.json'];
  assert.deepEqual((await readdir(archive)).sort(), [...expected, 'evidence-manifest.json'].sort());
  assert.deepEqual(Object.keys(manifest.files).sort(), expected.sort());
  for (const [name, expectedPin] of Object.entries(manifest.files)) assert.deepEqual(pin(await bytesAt(name)), expectedPin, name);

  const { candidate, fixtureBinding } = handoff;
  assert.equal(manifest.run, run);
  assert.equal(handoff.root, root);
  assert.equal(handoff.state, 'READY_FOR_MANUAL_PUBLICATIONS');
  assert.equal(handoff.b07, 'BACKEND_UNVERIFIED');
  assert.equal(handoff.formalStarts, 0);
  assert.equal(handoff.command, command);
  assert.equal(handoff.runRoot, win32.join(root, 'b07-interactive'));
  assert.equal(handoff.signalDirectory, win32.join(root, 'signals'));
  assert.equal(handoff.publishParent, win32.join(handoff.runRoot, 'case'));
  assert.equal(handoff.expectedV1Directory, win32.join(handoff.publishParent, '02_Agent脱敏材料'));
  assert.equal(handoff.fixture, win32.join(root, 'fixture', 'fixture.json'));
  assert.equal(handoff.material, win32.join(root, 'fixture', 'single.txt'));
  assert.deepEqual(Object.keys(fixtureBinding).sort(), ['fields', 'files']);
  assert.deepEqual(fixtureBinding.fields, ['original', 'safeV1', 'safeV2']);
  assert.deepEqual(Object.keys(fixtureBinding.files).sort(), ['fixture.json', 'single.txt']);
  for (const digest of Object.values(fixtureBinding.files)) assert.match(digest, sha256);
  assert.notEqual(fixtureBinding.files['fixture.json'], previous.fixtureSha256);
  assert.notEqual(fixtureBinding.files['single.txt'], previous.materialSha256);
  assert.equal(candidate.productCommit, binding.productCommit);
  assert.equal(candidate.readOnly, true);
  assert.deepEqual(candidate.zip, { bytes: binding.bytes, sha256: binding.sha256 });
  assert.equal(candidate.portableManifest.sha256, binding.payloadManifestSha256);
  assert.equal(candidate.keyFiles.length, 15);
  assert.deepEqual(candidate.keyFiles, binding.pins);
  assert.equal(candidate.electronSha256, binding.pins.find(row => row.path === 'runtime/electron/electron.exe').sha256);
  assert.equal(candidate.electron, win32.join(root, 'bootstrap', 'CaseRedactor-Paddle', 'runtime', 'electron', 'electron.exe'));
});

test('B07 v3 puts the Chinese publication checklist and exact paths before the first Enter', async () => {
  const [cmd, script, messages, handoff, report] = await Promise.all([
    bytesAt('run-b07-v3.cmd', tools),
    execFileSync('git', ['show', `${v3DeploymentCommit}:tools/wb08/b07-probe/run-b07-v2.ps1`], {
      cwd: new URL('../../', import.meta.url),
    }),
    jsonAt('b07-v3-messages.json', tools),
    jsonAt('handoff.json'), bytesAt('WB08-C01-B07-v3客机接力部署-20261125.md', new URL('../../docs/verification/', import.meta.url)),
  ]);
  const cmdText = cmd.toString();
  assert.match(cmdText, /if not "%~1"=="--smoke" exit \/b 2/u);
  assert.match(cmdText, /run-b07-v2\.ps1" -Root "%~dp0\." -V3 -Smoke/u);
  assert.match(cmdText, /:interactive\r?\n[^\r\n]+run-b07-v2\.ps1" -Root "%~dp0\." -V3\r?\n/u);
  const runtime = { machine: 'DESKTOP-NTBK127', account: 'DESKTOP-NTBK127\\小李', session: 1,
    archive: handoff.candidate.sourceZip, electron: handoff.candidate.electron, messages };
  for (const [name, delivered] of [['run-b07-v3.cmd', Buffer.from(cmdText.replace(/\r?\n/gu, '\r\n'))],
    ['tools/wb08/b07-probe/run-b07-v2.ps1', Buffer.from(script.toString().replace(/\r\n/gu, '\n'))],
    ['runtime.json', Buffer.from(JSON.stringify(runtime, null, 2) + '\n')]]) {
    const { name: actual, ...filePin } = handoff.launchFiles.find(row => row.name === name);
    assert.equal(actual, name);
    assert.deepEqual(pin(delivered), filePin);
  }
  const ps = script.toString();
  const ready = ps.indexOf("if ($V3 -and $step -eq 'v1-ready')");
  const enter = ps.indexOf('[ConsoleKey]::Enter', ready);
  assert.ok(ready >= 0 && enter > ready);
  const checklist = ps.slice(ready, enter);
  assert.match(checklist, /\$runtime\.messages\.v1[\s\S]*Join-Path \$runRoot 'case'[\s\S]*Join-Path \$fixtureDir 'single\.txt'[\s\S]*Join-Path \$fixtureDir 'fixture\.json'[\s\S]*\$runtime\.messages\.firstEnter/u);
  assert.match(messages.v1, /刚刚打开的候选 09 窗口.*别用旧窗口.*safeV1.*确认安全预览/u);
  assert.match(messages.firstEnter, /发布当前计划.*V1 实际发布成功.*b07-interactive\\case\\02_Agent脱敏材料.*第一次 Enter/u);
  assert.ok(report.toString().split(/\r?\n/u).includes(command));
});

test('B07 v3 smoke reached the real Main once and left the formal run untouched', async () => {
  const [smoke, end, handoff] = await Promise.all(['smoke-readback.json', 'final-readback.json', 'handoff.json'].map(name => jsonAt(name)));
  const { execution, probe, cleanup, outputBytes } = smoke;
  assert.equal(smoke.dispatches, 1);
  assert.equal(execution.status, 'OBSERVED');
  assert.equal(execution.account, 'DESKTOP-NTBK127\\小李');
  assert.equal(execution.elevated, false);
  assert.equal(execution.session, 1);
  assert.equal(execution.integrityRid, 8192);
  assert.equal(execution.formalStarts, 0);
  assert.equal(execution.materialCount, 1);
  assert.equal(execution.smokeCommand, `${command} --smoke`);
  assert.equal(execution.commandExitCode, 0);
  assert.equal(execution.probeExitCode, 0);
  assert.equal(probe.status, 'MAIN_BRIDGE_ONLY');
  assert.equal(probe.appExit, 'CLOSED');
  assert.equal(probe.reply.action, 'release.status');
  assert.equal(probe.reply.ok, false);
  assert.equal(probe.reply.code, 'WORKSPACE_CONFLICT');
  assert.equal(probe.reply.uiObservation, 'BEFORE_AND_AFTER');
  assert.equal(probe.candidate.payloadManifestSha256, handoff.candidate.portableManifest.sha256);
  assert.deepEqual(JSON.parse(outputBytes['result.json']), probe);
  assert.equal(outputBytes['stderr.log'], '');
  assert.equal(outputBytes['exit-code.txt'].trim(), '0');
  for (const [name, digest] of Object.entries(execution.files)) assert.deepEqual(pin(Buffer.from(outputBytes[name])), digest, name);
  assert.equal(cleanup.lastTaskResult, 0);
  assert.equal(cleanup.logonType, 'Interactive');
  assert.equal(cleanup.runLevel, 'Limited');
  assert.equal(cleanup.remaining, false);
  assert.equal(end.remaining, false);
  assert.equal(end.smokeDispatched, true);
  assert.equal(end.interactiveStarted, false);
  assert.equal(end.candidateProcessCount, 0);
  assert.deepEqual(end.candidateProcesses, []);
  assert.deepEqual(end.relatedTasks, []);
  assert.equal(end.transportScratch.remaining, false);
  for (const receipt of [execution, end]) {
    assert.equal(receipt.interactiveRunExists, false);
    assert.equal(receipt.signalDirectoryExists, false);
  }
  assert.equal(smoke.b07, 'BACKEND_UNVERIFIED');
});

test('B07 v3 matches v2 baseline and freezes both old handoff trees, seven releases and 49 cases', async () => {
  const [hostBefore, hostAfter, before, after, end, comparison, priorHost, priorGuest, priorEnd] = await Promise.all([
    ...['host-before.json', 'host-after.json', 'guest-before.json', 'guest-after.json', 'final-readback.json',
      'protection-comparison.json'].map(name => jsonAt(name)),
    ...['host-after.json', 'guest-after.json', 'final-readback.json'].map(name => jsonAt(name, v2)),
  ]);
  assert.deepEqual({ ...hostBefore, run: priorHost.run }, priorHost);
  assert.deepEqual(hostAfter, hostBefore);
  assert.deepEqual(before.protection, priorGuest.protection);
  assert.deepEqual(after.protection, before.protection);
  assert.equal(after.protection.releases, 7);
  assert.equal(after.protection.cases, 49);
  assert.equal(after.protection.oldStation.fileCount, 41571);
  assert.deepEqual(after.v2Handoff, before.v2Handoff);
  assert.match(before.v2Handoff.root.path, /\\c01-b07-guest-v2-20261125$/u);
  assert.match(before.v2Handoff.treeSha256, sha256);
  assert.ok(before.v2Handoff.fileCount > 0);
  assert.equal(before.v2Handoff.linkCount, 0);
  for (const tasks of [before.historicalTasks, after.historicalTasks, end.preExistingTasks]) {
    assert.deepEqual(tasks, priorEnd.preExistingTasks);
    assert.equal(tasks.length, 19);
    assert.ok(tasks.every(task => task.state === 'Ready'));
  }
  for (const key of ['baselineHost', 'baselineGuest', 'host', 'guest', 'oldV2Handoff', 'historicalTasks']) {
    assert.equal(comparison[key], 'MATCH', key);
  }
  assert.equal(comparison.b07, 'BACKEND_UNVERIFIED');
});
