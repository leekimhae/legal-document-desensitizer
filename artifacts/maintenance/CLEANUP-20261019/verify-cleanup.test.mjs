import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const plan = JSON.parse(readFileSync(resolve(here, 'plan.json'), 'utf8'));
const result = JSON.parse(readFileSync(resolve(here, 'result.json'), 'utf8'));
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const streamDigest = async path => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
};
const retained = new Set(plan.protected.map(entry => entry.path));
const scoped = path => resolve(root, path);
const inventory = path => {
  if (!existsSync(path)) return [];
  assert.ok(!lstatSync(path).isSymbolicLink(), path);
  return readdirSync(path, { withFileTypes: true }).flatMap(entry => {
    const full = resolve(path, entry.name);
    assert.ok(!lstatSync(full).isSymbolicLink(), full);
    return entry.isDirectory() ? inventory(full) : [relative(root, full).replaceAll('\\', '/')];
  });
};
const normalizedStatus = lines => lines.filter(Boolean).filter(line => {
  const path = line.slice(3).replace(/^"|"$/g, '');
  if (path === 'docs/操作日志.md' || path.startsWith('artifacts/maintenance/')) return false;
  return !plan.targets.some(target => path === target.path || path.startsWith(`${target.path}/`));
}).sort();

test('cleanup was confined to seven named unpack roots and 950 named synthetic fixture roots', () => {
  assert.equal(plan.fixedRoots.length, 7);
  assert.equal(plan.targets.length, 957);
  assert.equal(new Set(plan.targets.map(target => target.path)).size, 957);
  for (const target of plan.targets) {
    const rel = relative(root, scoped(target.path));
    assert.ok(!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..\\'));
    assert.ok(plan.fixedRoots.includes(target.path) || plan.mockParents.some(parent =>
      dirname(target.path).replaceAll('\\', '/') === parent && target.path.startsWith(`${parent}/mock-apply-`)));
  }
});

test('every retained archive, log, receipt, diagnostic, and installer input is unchanged', async () => {
  for (const entry of plan.protected) {
    assert.ok(existsSync(scoped(entry.path)), entry.path);
    assert.equal(lstatSync(scoped(entry.path)).size, entry.bytes, entry.path);
    assert.equal(await streamDigest(scoped(entry.path)), entry.sha256, entry.path);
  }
  assert.ok(plan.protected.some(entry => entry.path.endsWith('/preflight/pkg.zip')));
  assert.equal(plan.protected.filter(entry => /\/repro\/pass-[a-d]\.zip$/.test(entry.path)).length, 4);
  assert.equal(plan.protected.filter(entry => entry.path.includes('/mock-apply-')).length, 1115);
  for (const path of ['probe-user-data', 'probe-local-app-data']) {
    assert.ok(existsSync(scoped(`artifacts/WB-08/unicode-fix-20261017/package-probe/${path}`)), path);
  }
  const identity = JSON.parse(readFileSync(scoped('artifacts/WB-08/unicode-fix-20261017/package-identity.json'), 'utf8'));
  assert.equal(plan.protected.find(entry => entry.path === relative(root, identity.archive).replaceAll('\\', '/')).sha256, identity.archiveSha256);
});

test('all authorized fixture files were removed and only protected leaves remain under targets', () => {
  assert.equal(result.status, 'completed');
  assert.equal(result.planSha256, digest(resolve(here, 'plan.json')));
  assert.equal(result.targets.length, plan.targets.length);
  assert.equal(result.removedFiles, plan.plannedFiles);
  assert.equal(result.removedBytes, plan.plannedBytes);
  assert.equal(result.protectedVerified, plan.protected.length);
  for (const target of plan.targets) {
    const files = inventory(scoped(target.path));
    assert.equal(files.length, target.keepCount, target.path);
    for (const file of files) assert.ok(retained.has(file), file);
  }
});

test('pre-existing tracked changes and deletions retain their exact bytes and unrelated Git status', () => {
  for (const entry of plan.dirtyBefore) {
    assert.equal(existsSync(scoped(entry.path)), entry.exists, entry.path);
    if (entry.exists) assert.equal(digest(scoped(entry.path)), entry.sha256, entry.path);
  }
  const current = execFileSync('git', ['-c', 'core.quotepath=false', 'status', '--porcelain=v1', '--untracked-files=normal'], { cwd: root, encoding: 'utf8' }).trimEnd().split(/\r?\n/);
  assert.deepEqual(normalizedStatus(current), normalizedStatus(plan.gitStatusBefore));
});
