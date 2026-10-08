import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// EOF tests must observe the missing cleanup event before recovering their jobs.
// Use the production recovery protocol; deleting journals would strand the ACLs.
export const caseEngineRecoveryBudget = jobs => Math.max(600_000, jobs * 90_000);
export function recoverCaseEngineTestJobs(root, recoveryRoot) {
  if (!existsSync(recoveryRoot)) return 0;
  const journals = () => readdirSync(recoveryRoot).filter(name => name.endsWith('.sidecar.json'));
  const before = journals().length;
  if (before === 0) return 0;
  const started = Date.now(), budgetMs = caseEngineRecoveryBudget(before);
  console.log(JSON.stringify({ phase: 'test-recovery-start', jobs: before, budgetMs, at: new Date().toISOString() }));
  const body = Buffer.from(JSON.stringify({ protocolVersion: 1, type: 'host.recover', installRoot: root, recoveryRoot }));
  const header = Buffer.alloc(4); header.writeUInt32BE(body.length);
  const result = spawnSync(join(root, 'out/native/SidecarHost.exe'), [], {
    input: Buffer.concat([header, body]), windowsHide: true, timeout: budgetMs,
  });
  assert.equal(result.status, 0, `test-job recovery failed: ${result.error?.code ?? result.status}`);
  assert.equal(result.stderr.length, 0, 'recovery must not write to stderr');
  const bytes = result.stdout;
  assert.ok(bytes.length >= 4, 'recovery must return a framed acknowledgement');
  assert.equal(bytes.readUInt32BE(0), bytes.length - 4, 'recovery must return exactly one complete frame');
  assert.deepEqual(JSON.parse(bytes.subarray(4).toString('utf8')),
    { type: 'host', protocolVersion: 1, event: 'recovered', jobs: before });
  assert.equal(journals().length, 0, 'a completed test suite must leave no recovery jobs');
  console.log(JSON.stringify({ phase: 'test-recovery-complete', jobs: before, elapsedMs: Date.now() - started }));
  return before;
}
