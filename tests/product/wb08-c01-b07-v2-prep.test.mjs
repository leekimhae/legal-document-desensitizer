import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';

const root = new URL('../../artifacts/WB-08/c01-b07-guest-v2-prep-20261125/', import.meta.url);
const bytes = name => readFile(new URL(name, root));
const json = async name => JSON.parse(await bytes(name));
const pin = value => ({ bytes: value.length, sha256: createHash('sha256').update(value).digest('hex') });

test('B07 v2 preparation receipts match the byte manifest and the guest smoke readback', async () => {
  const manifest = await json('evidence-manifest.json');
  for (const { name, ...expected } of manifest.files) assert.deepEqual(pin(await bytes(name)), expected, name);
  const ordinary = await json('ordinary-result.json');
  assert.equal(ordinary.status, 'OBSERVED');
  assert.equal(ordinary.elevated, false);
  assert.equal(ordinary.session, 1);
  assert.equal(ordinary.integrityRid, 8192);
  assert.equal(ordinary.formalStarts, 0);
  assert.equal(ordinary.commandExitCode, 0);
  assert.equal(ordinary.probeExitCode, 0);
  for (const name of ['result.json', 'stderr.log', 'exit-code.txt']) assert.deepEqual(pin(await bytes(name)), ordinary.files[name]);
  assert.equal((await bytes('exit-code.txt')).toString().trim(), '0');
  const smoke = await json('result.json');
  assert.equal(smoke.status, 'MAIN_BRIDGE_ONLY');
  assert.equal(smoke.appExit, 'CLOSED');
  assert.equal(smoke.reply.code, 'WORKSPACE_CONFLICT');
  await assert.rejects(verifyEvidence(smoke.evidence), { message: 'EVIDENCE_SHAPE' });

  const [old, local, consoleRun] = await Promise.all(['local-reproduction.json', 'local-check.json', 'local-console.json'].map(json));
  assert.equal(old.runtime.stdinIsTTY, null);
  assert.deepEqual(JSON.parse(old.stdout), { status: 'UNVERIFIED', code: 'ARGUMENTS' });
  assert.equal(old.rootCreated, false);
  assert.equal(old.exitCode, 1);
  assert.equal(local.stdinIsTTY, null);
  assert.equal(local.smokeExitCode, 0);
  assert.equal(local.smoke.appExit, 'CLOSED');
  assert.equal(local.signal.waited, true);
  assert.equal(local.signal.code, 'WORKSPACE_BINDING');
  assert.equal(local.signal.v2Prompt, false);
  assert.equal(consoleRun.signalBytes, 0);
  assert.ok(Date.parse(consoleRun.signalCreatedUtc) > Date.parse(consoleRun.promptCreatedUtc));
  assert.equal(consoleRun.afterEnter.appExit, 'CLOSED');
  assert.equal(consoleRun.exitCode, 1);
  assert.equal(consoleRun.fixturePublications, 0);
});

test('B07 v2 protects the old handoff and leaves no new task, process, formal run or signal', async () => {
  const [before, after, hostBefore, hostAfter, end, scheduler, cleanup, comparison] = await Promise.all([
    'guest-before.json', 'guest-after.json', 'host-before.json', 'host-after.json', 'final-readback.json',
    'scheduler-baseline.json', 'cleanup.json', 'protection-comparison.json',
  ].map(json));
  assert.deepEqual(hostBefore, hostAfter);
  assert.equal(before.status, 'OBSERVED');
  assert.equal(after.status, 'OBSERVED');
  assert.deepEqual(before.protection, after.protection);
  assert.match(before.protection.oldStation.root.path, /\\c03-c01-guest-s1-20261125$/u);
  assert.match(before.protection.oldStation.treeSha256, /^[a-f0-9]{64}$/u);
  assert.deepEqual(end.preExistingTasks, scheduler);
  assert.deepEqual(end.relatedTasks, []);
  assert.deepEqual(end.candidateProcesses, []);
  assert.equal(end.remaining, false);
  assert.equal(cleanup.remaining, false);
  assert.equal(cleanup.lastTaskResult, 0);
  assert.equal(end.interactiveStarted, false);
  assert.equal(end.signalDirectoryExists, false);
  assert.equal(end.interactiveRunExists, false);
  assert.equal(comparison.host, 'MATCH');
  assert.equal(comparison.guest, 'MATCH');
  assert.equal(comparison.b07, 'BACKEND_UNVERIFIED');
});
