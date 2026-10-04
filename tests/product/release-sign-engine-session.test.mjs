import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as commits from '../../desktop/electron/case/commit-store.ts';

const RELATIVE = '04_审计与恢复/release-signatures.jsonl';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('signature append uses expected pre-state and preserves winner on stale CAS', async t => {
  assert.equal(typeof commits.appendArtifactLine, 'function', 'fixed artifact CAS writer exists');
  const root = await mkdtemp(join(tmpdir(), 'wb04b-sign-cas-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '04_审计与恢复'));
  await commits.withCaseLock(root, async broker => {
    await commits.appendArtifactLine(broker, root, RELATIVE, '{"first":1}\n', null, null);
    const before = await readFile(join(root, RELATIVE));
    await commits.appendArtifactLine(broker, root, RELATIVE, '{"second":2}\n',
      before.length, sha(before));
    await assert.rejects(commits.appendArtifactLine(broker, root, RELATIVE, '{"stale":3}\n',
      before.length, sha(before)), error => error.code === 'PATH_CHANGED');
    assert.equal((await readFile(join(root, RELATIVE), 'utf8')),
      '{"first":1}\n{"second":2}\n');
  });
});
test('artifact writer rejects other paths before I/O', async () => {
  assert.equal(typeof commits.appendArtifactLine, 'function');
  await assert.rejects(commits.appendArtifactLine(null, 'C:\\case',
    '06_发布区/release-signatures.jsonl', '{}\n', null, null),
    error => error.code === 'PATH_DENIED');
});

test('pure signing job uses the real host with no material or ledger file ACL', async t => {
  assert.equal(existsSync('desktop/electron/release/release-sign-engine-session.ts'), true);
  const { runSignatureCalculation } = await import(
    '../../desktop/electron/release/release-sign-engine-session.ts');
  const recoveryRoot = await mkdtemp(join(tmpdir(), 'wb04b-sign-host-'));
  t.after(() => rm(recoveryRoot, { recursive: true, force: true }));
  const code = `import sys,json
sys.path.insert(0,'python-core/tests')
from test_signature_worker import SignatureWorkerTests
f=SignatureWorkerTests();f.setUp()
try: print(json.dumps(f.request()['params']))
finally: f.doCleanups()`;
  const params = JSON.parse(execFileSync('.runtime/python/python.exe', ['-X', 'utf8', '-B',
    '-c', code], { encoding: 'utf8', windowsHide: true }));
  params.correlationId = randomUUID();
  const answer = await runSignatureCalculation({ installRoot: process.cwd(), recoveryRoot },
    randomUUID(), params, new AbortController().signal);
  assert.equal(answer.record.manifestDigest, params.manifestSha256);
  assert.deepEqual(JSON.parse(answer.line), answer.record);
  const { readdir } = await import('node:fs/promises');
  assert.deepEqual(await readdir(recoveryRoot), []);
});
