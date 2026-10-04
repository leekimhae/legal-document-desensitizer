import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { verifyContainer, bytesDigest } from '../../desktop/electron/case/commit-container.ts';

test('current recovery producer emits bound containers and preserves all declared refusal cases', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'wb04b-recovery-container-'));
  const call = (op, name) => {
    const child = spawnSync(resolve('.runtime/python/python.exe'),
      ['-B', 'tools/sensitive/sensitive_harness.py', 'recovery'], {
        input: JSON.stringify({ op, scratch: join(scratch, name) }), encoding: 'utf8',
        maxBuffer: 2 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout);
  };
  try {
    const battery = call('battery', 'battery');
    for (const row of battery.records)
      for (const [key, expected] of Object.entries(row.declared))
        assert.deepEqual(row.observed[key], expected, `${row.caseId}: ${key}`);
    const flow = call('flow', 'flow');
    const raw = Buffer.from(JSON.stringify(flow.unsealed));
    const validated = verifyContainer(raw);
    assert.equal(validated.ok, true);
    assert.equal(flow.unsealed.action, 'recovery.run');
    assert.equal(flow.unsealed.payload.records.length, 2);
    assert.equal(flow.receipt.containerSha256, flow.unsealed.containerSha256);
    assert.equal(flow.receipt.plaintextSha256, flow.onDiskSha256);
    assert.equal(flow.receipt.plaintextBytes, flow.onDiskBytes);
    assert.notEqual(bytesDigest(raw), flow.onDiskSha256, 'wire reserialization is not a disk measurement');
    assert.equal(flow.closed, true);
    assert.equal(flow.keyLoaded, false);
  } finally { await rm(scratch, { recursive: true, force: true }); }
});
