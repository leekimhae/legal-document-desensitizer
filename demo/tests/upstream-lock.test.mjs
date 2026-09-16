import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const verifier = join(repoRoot, 'tools', 'verify-upstream-lock.mjs');
const lockPath = join(repoRoot, 'references', 'upstream', 'legal-document-desensitizer.lock.json');

function verify(path = lockPath) {
  return spawnSync(process.execPath, [verifier, path], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

async function verifyMutatedLock(name, mutate) {
  const fixtureDirectory = await mkdtemp(join(tmpdir(), 'upstream-lock-'));
  try {
    const lock = JSON.parse(await readFile(lockPath, 'utf8'));
    mutate(lock);
    const fixturePath = join(fixtureDirectory, `${name}.lock.json`);
    await writeFile(fixturePath, JSON.stringify(lock), 'utf8');
    return verify(fixturePath);
  } finally {
    await rm(fixtureDirectory, { recursive: true, force: true });
  }
}

test('T00.1 lock resolves the upstream repository to immutable Git objects', () => {
  const result = verify();

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /commit 033b1e545bddf43d96d626d2b97783ef9316cb83/);
  assert.match(result.stdout, /tree 49abdfdf995c83e090890235cfaeaa065d213317/);
  assert.match(result.stdout, /47 entries/);
});

test('T00.1 verifier rejects a floating main-branch browse URL', async () => {
  const result = await verifyMutatedLock('floating', (lock) => {
    lock.immutableUrls.browse = `https://github.com/Lirunyi-123/legal-document-desensitizer/tree/main?claimed=${lock.pin.commit}`;
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /browse URL must exactly match the pinned snapshot/);
});

test('T00.1 verifier rejects malformed key blob identities', async () => {
  const result = await verifyMutatedLock('malformed', (lock) => {
    lock.snapshot.keyBlobs[0].sha = 'main';
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /key blob sha must be a 40-character Git object id/);
});

test('T00.1 verifier rejects well-formed but drifted pinned identities', async () => {
  for (const [name, mutate, expectedError] of [
    ['parent', (lock) => { lock.pin.parent = '0'.repeat(40); }, /parent does not match the reviewed snapshot/],
    ['blob', (lock) => { lock.snapshot.keyBlobs[0].sha = '0'.repeat(40); }, /key blob identity does not match: README\.md/],
    ['blob-size', (lock) => { lock.snapshot.keyBlobs[0].size += 1; }, /key blob identity does not match: README\.md/],
  ]) {
    const result = await verifyMutatedLock(`drifted-${name}`, mutate);
    assert.notEqual(result.status, 0, `${name} drift should fail`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.1 verifier requires the canonical immutable URL keys and hosts', async () => {
  for (const [name, mutate, expectedError] of [
    ['host', (lock) => { lock.immutableUrls.archive = `https://example.com/archive/${lock.pin.commit}.zip`; }, /archive URL must exactly match the pinned snapshot/],
    ['key', (lock) => { lock.immutableUrls.download = lock.immutableUrls.rawBase; delete lock.immutableUrls.rawBase; }, /immutableUrls must contain exactly browse, archive and rawBase/],
  ]) {
    const result = await verifyMutatedLock(`url-${name}`, mutate);
    assert.notEqual(result.status, 0, `${name} mutation should fail`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.1 verifier rejects unsafe repository-relative blob paths', async () => {
  for (const [name, path] of [
    ['traversal', '../../outside'],
    ['absolute', '/outside'],
    ['windows', 'tests\\outside.jsonl'],
  ]) {
    const result = await verifyMutatedLock(`path-${name}`, (lock) => {
      lock.snapshot.keyBlobs.push({ path, sha: '0'.repeat(40), size: 1 });
    });
    assert.notEqual(result.status, 0, `${name} path should fail`);
    assert.match(result.stderr, /key blob path must be a canonical repository-relative POSIX path/);
  }
});
