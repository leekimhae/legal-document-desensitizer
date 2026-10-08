import assert from 'node:assert/strict';
import { lstat, mkdtemp, realpath, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';

// Retain the exact object created by this invocation. Never discover ownership
// from a prefix during cleanup, and never follow a replacement junction.
export async function createOwnedTestRoot(prefix, parent = tmpdir()) {
  assert.match(prefix, /^[A-Za-z0-9-]+-$/);
  const canonicalParent = await realpath(parent);
  const path = await mkdtemp(join(canonicalParent, prefix));
  const initial = await lstat(path);
  const canonical = await realpath(path);
  const part = relative(canonicalParent, canonical);
  assert.ok(!isAbsolute(part) && part.startsWith(prefix) && !part.includes('/') && !part.includes('\\'));
  let removed = false;
  return { path, async remove({ recursive = false } = {}) {
    if (removed) return;
    const current = await lstat(path);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()
      && current.dev === initial.dev && current.ino === initial.ino
      && await realpath(path) === canonical && await realpath(canonicalParent) === canonicalParent,
    'owned temp root identity changed');
    if (recursive) await rm(path, { recursive: true });
    else await rmdir(path); // A successful formal run must already be empty.
    await assert.rejects(lstat(path), { code: 'ENOENT' });
    removed = true;
  } };
}
