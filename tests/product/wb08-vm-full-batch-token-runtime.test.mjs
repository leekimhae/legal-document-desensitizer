import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
// Existing QA-only raw PS5 capture harness. Importing it starts no Electron,
// Host or VM; this test executes only a read-only query of its own Node PID.
import { captureTokenProbe, parseTokenProbeCapture } from '../../tools/wb08/vm-full-batch/policy.mjs';

function prefix() {
  const root = resolve('.task-work'); mkdirSync(root, { recursive: true });
  return join(mkdtempSync(join(root, 'wb08-business-token-runtime-')), 'probe');
}
const source = () => readFileSync(new URL('../../tools/wb08/vm-full-batch/token-proof.ps1', import.meta.url), 'utf8');

test('business producer runs in fresh PS5 without progress stderr and retains exact token-query streams', async () => {
  const nonce = randomUUID(), targetPid = process.pid;
  const capture = await captureTokenProbe({ source: source(), targetPid, nonce, evidencePrefix: prefix() });
  assert.equal(capture.exitCode, 0);
  assert.equal(capture.stderr.length, 0, 'PS5 first-use progress must be suppressed by the producer, never filtered after capture');
  const proof = parseTokenProbeCapture(capture);
  assert.equal(proof.nonce, nonce); assert.equal(proof.targetPid, targetPid);
  assert.ok(Number.isInteger(proof.tokenIntegrityRid));
  assert.deepEqual(await readFile(capture.evidence.stdout.path), capture.stdout);
  assert.deepEqual(await readFile(capture.evidence.stderr.path), capture.stderr);
  const record = JSON.parse(await readFile(capture.evidence.recordPath, 'utf8'));
  assert.equal(record.exitCode, 0); assert.equal(record.stderr.bytes, 0);
  assert.equal(record.stdout.bytes, capture.stdout.length);
});

test('business producer progress suppression preserves unknown stderr as a hard failure with raw evidence', async () => {
  const capture = await captureTokenProbe({ source: source() + "\n[Console]::Error.Write('UNKNOWN-BUSINESS-TOKEN-STDERR')\n",
    targetPid: process.pid, nonce: randomUUID(), evidencePrefix: prefix() });
  assert.equal(capture.exitCode, 0);
  assert.equal(capture.stderr.toString('utf8'), 'UNKNOWN-BUSINESS-TOKEN-STDERR');
  assert.throws(() => parseTokenProbeCapture(capture), /TOKEN_PROBE_STDERR/u);
  assert.deepEqual(await readFile(capture.evidence.stderr.path), capture.stderr);
});
