import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import test from 'node:test';
import { verifyArchiveIdentity } from '../../tools/portable/archive-identity.mjs';

test('archive evidence refuses replacement bytes and an alternate path with the old digest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-archive-identity-'));
  const path = join(root, 'current.zip'), alternate = join(root, 'older.zip');
  const bytes = Buffer.from('original synthetic archive bytes');
  const record = { path, sha256: createHash('sha256').update(bytes).digest('hex') };
  try {
    await writeFile(path, bytes); await writeFile(alternate, bytes);
    assert.equal(await verifyArchiveIdentity(record, path), record.sha256);
    await writeFile(path, Buffer.from('replaced synthetic archive bytes'));
    await assert.rejects(verifyArchiveIdentity(record, path), /archive bytes changed/u);
    await assert.rejects(verifyArchiveIdentity({ ...record, path: alternate }, path), /archive path changed/u);
  } finally {
    const owned = relative(tmpdir(), root); assert.ok(!isAbsolute(owned) && /^wb04a-archive-identity-[\w-]+$/u.test(owned));
    await rm(root, { recursive: true, force: true });
  }
});
