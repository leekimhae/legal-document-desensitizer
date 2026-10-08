import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import promises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Only the historical QA unit cases use this scoped virtual filesystem.
// The formal current-window and current-package tests never call this helper.
export async function withMetadataHistory(t, body) {
  const repo = resolve('.');
  const originalRead = promises.readFile, originalLstat = promises.lstat;
  const originalStream = fs.createReadStream;
  const descriptor = JSON.parse(await originalRead('artifacts/WB-04b/historical/metadata-before-case-lock-fix/fixture.json'));
  assert.equal(descriptor.historicalUnitFixtureOnly, true); assert.equal(descriptor.formalPass, false);
  const redirected = new Map();
  for (const [name, record] of Object.entries(descriptor.files)) {
    const destination = resolve(repo, record.path), from = resolve(repo, name);
    assert.ok(!isAbsolute(relative(repo, destination)) && !relative(repo, destination).startsWith('..'));
    assert.equal((await originalLstat(destination)).isSymbolicLink(), false);
    if (!record.archive) assert.equal(sha(await originalRead(destination)), record.sha256);
    redirected.set(from, destination);
  }
  const windowRaw = await originalRead(descriptor.windowPath), packagedRaw = await originalRead(descriptor.packagedPath);
  assert.equal(sha(windowRaw), descriptor.windowSha256); assert.equal(sha(packagedRaw), descriptor.packagedSha256);
  const packaged = JSON.parse(packagedRaw), historicalTempParent = dirname(packaged.cleanup.path);
  const redirect = path => typeof path === 'string' ? redirected.get(resolve(path)) ?? path : path;
  t.mock.method(promises, 'readFile', (path, ...args) => originalRead(redirect(path), ...args));
  t.mock.method(promises, 'lstat', (path, ...args) => originalLstat(redirect(path), ...args));
  t.mock.method(fs, 'createReadStream', (path, ...args) => originalStream(redirect(path), ...args));
  // Admit the archived report bytes before binding its historical temp parent.
  // Keep process.env untouched and restore the live validator binding below.
  t.mock.method(os, 'tmpdir', () => historicalTempParent);
  syncBuiltinESMExports();
  try { return await body({ window: JSON.parse(windowRaw), packaged, repo }); }
  finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
}
