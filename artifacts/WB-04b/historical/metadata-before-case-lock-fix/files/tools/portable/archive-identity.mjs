import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function verifyArchiveIdentity(record, expectedPath) {
  assert.equal(resolve(record.path), resolve(expectedPath), 'archive path changed');
  assert.match(record.sha256, /^[a-f0-9]{64}$/u);
  const before = await lstat(expectedPath, { bigint: true });
  assert.ok(before.isFile() && !before.isSymbolicLink(), 'archive must be a plain file');
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(expectedPath)) hash.update(bytes);
  const after = await lstat(expectedPath, { bigint: true });
  for (const key of ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'])
    assert.equal(after[key], before[key], 'archive changed during verification');
  const digest = hash.digest('hex');
  assert.equal(digest, record.sha256, 'archive bytes changed');
  return digest;
}
