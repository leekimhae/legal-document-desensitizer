import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import * as policy from '../../tools/wb08/vm-full-batch/policy.mjs';
function prefix() { const p = resolve('.task-work'); mkdirSync(p, { recursive: true }); return join(mkdtempSync(join(p, 'business-token-capture-')), 'probe'); }

test('business capture queries fresh PS5 and retains both original streams before parsing', async () => {
  assert.equal(typeof policy.captureTokenProbe, 'function');
  const nonce = randomUUID(), source = readFileSync(resolve('tools/wb08/vm-full-batch/token-proof.ps1'), 'utf8');
  const capture = await policy.captureTokenProbe({ source, targetPid: process.pid, nonce, evidencePrefix: prefix() });
  assert.equal(capture.exitCode, 0); assert.equal(capture.stderr.length, 0);
  const value = policy.parseTokenProbeCapture(capture); assert.equal(value.nonce, nonce); assert.equal(value.targetPid, process.pid);
  for (const name of ['stdout', 'stderr']) assert.deepEqual(await readFile(capture.evidence[name].path), capture[name]);
});

test('business capture refuses whitespace stderr after durably saving it and never filters bytes', async () => {
  assert.equal(typeof policy.captureTokenProbe, 'function');
  const capture = await policy.captureTokenProbe({ source: "param([int]$TargetPid,[string]$Nonce);[Console]::Out.Write('{}');[Console]::Error.Write(' ')", targetPid: process.pid, nonce: randomUUID(), evidencePrefix: prefix() });
  assert.equal(capture.exitCode, 0); assert.deepEqual(capture.stderr, Buffer.from(' '));
  assert.deepEqual(await readFile(capture.evidence.stderr.path), capture.stderr);
  assert.throws(() => policy.parseTokenProbeCapture(capture), /TOKEN_PROBE_STDERR/u);
});

test('business capture preserves binary failure bytes and refuses an existing evidence prefix', async () => {
  assert.equal(typeof policy.captureTokenProbe, 'function');
  const args = { source: 'param([int]$TargetPid,[string]$Nonce);[Console]::OpenStandardOutput().WriteByte(255);[Console]::OpenStandardError().WriteByte(254);exit 7', targetPid: process.pid, nonce: randomUUID(), evidencePrefix: prefix() };
  const capture = await policy.captureTokenProbe(args); assert.equal(capture.exitCode, 7);
  assert.deepEqual(capture.stdout, Buffer.from([255])); assert.deepEqual(capture.stderr, Buffer.from([254]));
  assert.throws(() => policy.parseTokenProbeCapture(capture), /TOKEN_PROBE_EXIT/u);
  const before = await readFile(capture.evidence.recordPath);
  await assert.rejects(policy.captureTokenProbe(args), /EEXIST/u);
  assert.deepEqual(await readFile(capture.evidence.recordPath), before);
});
