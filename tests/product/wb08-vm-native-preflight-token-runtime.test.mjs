import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { captureTokenProbe, parseTokenProbeCapture } from '../../tools/wb08/vm-native-preflight/main.mjs';

function prefix() {
  const root = resolve('.task-work'); mkdirSync(root, { recursive: true });
  return join(mkdtempSync(join(root, 'wb08-token-runtime-')), 'probe');
}
const proofSource = () => readFileSync(resolve('tools/wb08/vm-native-preflight/token-proof.ps1'), 'utf8');

test('real fresh WindowsPS5 token query suppresses progress at producer and records original byte streams', async () => {
  const nonce = randomUUID(), targetPid = process.pid, evidencePrefix = prefix();
  const capture = await captureTokenProbe({ source: proofSource(), targetPid, nonce, evidencePrefix });
  assert.equal(capture.exitCode, 0);
  assert.equal(capture.stderr.length, 0, 'Fresh PS5 module progress must be suppressed, not filtered');
  const proof = parseTokenProbeCapture(capture);
  assert.equal(proof.nonce, nonce); assert.equal(proof.targetPid, targetPid);
  assert.deepEqual(await readFile(capture.evidence.stdout.path), capture.stdout);
  assert.deepEqual(await readFile(capture.evidence.stderr.path), capture.stderr);
  const metadata = JSON.parse(await readFile(capture.evidence.recordPath, 'utf8'));
  assert.equal(metadata.exitCode, 0); assert.equal(metadata.stderr.bytes, 0);
  assert.equal(metadata.targetPid, targetPid); assert.equal(metadata.nonce, nonce);
});

test('exit0 plus unknown stderr remains rejected after both raw streams are durably retained', async () => {
  const nonce = randomUUID(), evidencePrefix = prefix();
  const source = "param([int]$TargetPid,[string]$Nonce);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);[Console]::Out.Write('{\"proof\":true}');[Console]::Error.Write('UNKNOWN-STDERR');";
  const capture = await captureTokenProbe({ source, targetPid: process.pid, nonce, evidencePrefix });
  assert.equal(capture.exitCode, 0);
  assert.equal(capture.stderr.toString('utf8'), 'UNKNOWN-STDERR');
  assert.throws(() => parseTokenProbeCapture(capture), /TOKEN_PROBE_STDERR/u);
  assert.deepEqual(await readFile(capture.evidence.stderr.path), capture.stderr);
  assert.equal(JSON.parse(await readFile(capture.evidence.recordPath, 'utf8')).stderr.bytes, capture.stderr.length);
});

test('nonzero PS exit and binary stdout/stderr are retained without being treated as a proof', async () => {
  const source = 'param([int]$TargetPid,[string]$Nonce);$o=[Console]::OpenStandardOutput();$e=[Console]::OpenStandardError();$o.WriteByte(255);$e.WriteByte(254);exit 7';
  const capture = await captureTokenProbe({ source, targetPid: process.pid, nonce: randomUUID(), evidencePrefix: prefix() });
  assert.equal(capture.exitCode, 7); assert.deepEqual(capture.stdout, Buffer.from([255]));
  assert.deepEqual(capture.stderr, Buffer.from([254]));
  assert.throws(() => parseTokenProbeCapture(capture), /TOKEN_PROBE_EXIT/u);
  assert.deepEqual(await readFile(capture.evidence.stdout.path), capture.stdout);
  assert.deepEqual(await readFile(capture.evidence.stderr.path), capture.stderr);
});

test('an existing capture prefix refuses a second query and preserves its evidence bytes', async () => {
  const evidencePrefix = prefix(), args = { source: proofSource(), targetPid: process.pid, nonce: randomUUID(), evidencePrefix };
  const first = await captureTokenProbe(args), before = await readFile(first.evidence.recordPath);
  await assert.rejects(captureTokenProbe(args), /EEXIST/u);
  assert.deepEqual(await readFile(first.evidence.recordPath), before);
});
