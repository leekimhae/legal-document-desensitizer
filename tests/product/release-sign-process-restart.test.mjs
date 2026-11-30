import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJson } from '../../desktop/electron/case/commit-container.ts';

test('a real Main process exits after append; a new process reconciles and never appends twice', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb04b-sign-process-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '04_审计与恢复'));
  const input = { protocolVersion: 1, requestId: randomUUID(), workspaceId: randomUUID(),
    action: 'release.sign', clientToken: randomUUID(), releaseId: randomUUID(),
    manifestSha256: 'a'.repeat(64), safetyReportDigest: 'b'.repeat(64), reviewer: 'lawyer-001' };
  const content = { recordVersion: 'release-signature-v1', releaseId: input.releaseId,
    manifestDigest: input.manifestSha256, reportDigest: input.safetyReportDigest,
    reviewer: input.reviewer, ruleSetVersion: 'sensitive-rules-v5', policyVersion: 'sensitive-policy-v2',
    reportDocumentCount: 1, reportRefusedCount: 0, materialCount: 3,
    materialRoot: 'c'.repeat(64), signedAt: '2026-10-04T01:00:00Z', correlationId: randomUUID() };
  const record = { ...content, recordDigest: createHash('sha256')
    .update(canonicalJson(content)).digest('hex').slice(0, 32) };
  const prepared = { record, line: JSON.stringify(record) + '\n' };
  const setup = `import { readFileSync } from 'node:fs';
import { withCaseLock, appendArtifactLine } from './desktop/electron/case/commit-store.ts';
import { openSignIntent, SIGNATURE_ARTIFACT } from './desktop/electron/release/release-sign-intent.ts';
const {root,input,prepared}=JSON.parse(readFileSync(0,'utf8'));
`;
  const interrupted = spawnSync(process.execPath, ['--input-type=module', '-e', `${setup}
await withCaseLock(root,async broker=>{
  const intent=await openSignIntent(broker,root,input);
  await intent.begin(prepared,input.manifestSha256);
  await appendArtifactLine(broker,root,SIGNATURE_ARTIFACT,prepared.line,null,null);
  process.stdout.write(JSON.stringify({pid:process.pid,stage:'append-complete'})+'\\n');
  process.exit(23);
});`], { cwd: process.cwd(), input: JSON.stringify({ root, input, prepared }),
    encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  assert.equal(interrupted.status, 23, interrupted.stderr);
  assert.equal(interrupted.signal, null);
  const first = JSON.parse(interrupted.stdout);
  const resumed = spawnSync(process.execPath, ['--input-type=module', '-e', `${setup}
const result=await withCaseLock(root,async broker=>{
  const intent=await openSignIntent(broker,root,{...input,requestId:crypto.randomUUID()});
  return intent.replay;
});
process.stdout.write(JSON.stringify({pid:process.pid,result})+'\\n');`],
  { cwd: process.cwd(), input: JSON.stringify({ root, input, prepared }),
    encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.equal(resumed.signal, null);
  const second = JSON.parse(resumed.stdout);
  assert.notEqual(first.pid, second.pid);
  assert.equal(second.result.recordDigest, record.recordDigest);
  assert.equal((await readFile(join(root, '04_审计与恢复/release-signatures.jsonl'), 'utf8')),
    prepared.line);
  process.stdout.write(`restart-evidence firstPid=${first.pid} firstExit=23 secondPid=${second.pid} secondExit=0\n`);
});
