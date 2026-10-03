import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
const sha = b => createHash('sha256').update(b).digest('hex');
const parse = b => JSON.parse(b.toString('utf8').replace(/^\uFEFF/u, ''));
const handoff = parse(await readFile('artifacts/WB-04/pause-handoff-20261003.json'));
test('saved human pause retains original reports, source/runner bytes and explicit failed final gate', async () => {
  assert.equal(handoff.status, 'user-paused'); assert.equal(handoff.ordered.passed, 13); assert.equal(handoff.ordered.strictReconcileExitCode, 0);
  assert.equal(handoff.final.passed, 0); assert.equal(handoff.final.total, 25); assert.equal(handoff.final.actualExitCode, 1);
  assert.equal(handoff.final.failedGate, 'refresh-workspace-window');
  for (const r of handoff.files) { assert.ok(r.path.startsWith('artifacts/WB-04/') && !r.path.includes('..'));
    const b = await readFile(r.path); assert.equal(b.length, r.bytes); assert.equal(sha(b), r.sha256); }
  const candidateRaw = await readFile(handoff.sourceCandidate.path); assert.equal(sha(candidateRaw), handoff.sourceCandidate.sha256);
  const candidate = parse(candidateRaw); assert.equal(Object.keys(candidate.hashes).length, 200);
  for (const [p, expected] of Object.entries(candidate.hashes)) assert.equal(sha(await readFile(p)), expected);
  assert.equal(handoff.frozenRunnerBindings.length, 18);
  for (const r of handoff.frozenRunnerBindings) assert.equal(sha(await readFile(r.path)), r.sha256);
  assert.equal(sha(await readFile(handoff.stopMarker.path)), handoff.stopMarker.sha256);
  const processes = parse(await readFile(handoff.processCheck.path)); assert.deepEqual(processes.actors, []); assert.deepEqual(processes.oldParentsAlive, []);
});
test('new-window handoff links exist and describe the real next action without claiming completion', async () => {
  const path = 'docs/verification/WB-04a-暂停接续-20261003.md', text = await readFile(path, 'utf8');
  assert.ok(text.includes('0/25')); assert.ok(text.includes('首关')); assert.ok(text.includes('desktop/electron/workspace-acceptance.ts:84'));
  assert.ok(text.includes('新增改动会扩大 Git 变更集合')); assert.ok(text.includes('不能直接重复执行'));
  for (const m of text.matchAll(/\]\(([^)]+)\)/gu)) await access(resolve(dirname(path), m[1]));
});
