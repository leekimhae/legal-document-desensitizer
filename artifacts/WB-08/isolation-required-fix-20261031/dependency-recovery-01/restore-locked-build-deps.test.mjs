import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

let api = {};
try { api = await import('./restore-locked-build-deps.mjs'); }
catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
const fn = name => { assert.equal(typeof api[name], 'function', `${name} is required`); return api[name]; };
const main = 'E:/CodexData/Projects/2026案件脱敏软件';
const pnpm = `${main}/node_modules/.pnpm`;
const record = `${main}/artifacts/WB-08/isolation-required-fix-20261031/dependency-recovery-01`;
const receipt = `${record}/restore-v2.json`;
const planPath = `${record}/babel-recovery-plan.v2.json`;
const raw = fs.readFileSync(new URL('./babel-recovery-plan.v2.json', import.meta.url));
const plan = JSON.parse(raw);
const lock = fs.readFileSync(new URL('../../../../pnpm-lock.yaml', import.meta.url));
const hash = (bytes, algorithm) => createHash(algorithm).update(bytes).digest('hex');
const key = value => path.win32.resolve(value).replaceAll('\\', '/').toLowerCase();
const clone = () => structuredClone(plan);
function rejection(name, args, code) { const method = fn(name); assert.throws(() => method(...args), new RegExp(code)); }

class MemoryIO {
  constructor() { this.nodes = new Map(); this.writes = []; this.serial = 0; }
  directory(file) {
    const parent = path.win32.dirname(file);
    if (key(parent) !== key(file) && !this.nodes.has(key(parent))) this.directory(parent);
    this.nodes.set(key(file), { type: 'directory', ino: ++this.serial }); return this;
  }
  file(file, data = Buffer.from('fixture'), extra = {}) {
    this.directory(path.win32.dirname(file));
    this.nodes.set(key(file), { type: 'file', data: Buffer.from(data), ino: ++this.serial, ...extra }); return this;
  }
  link(file, target) {
    this.directory(path.win32.dirname(file));
    this.nodes.set(key(file), { type: 'link', target, ino: ++this.serial }); return this;
  }
  node(file) { const value = this.nodes.get(key(file)); if (!value) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' }); return value; }
  lstatSync(file) {
    const n = this.node(file);
    return { isFile: () => n.type === 'file', isDirectory: () => n.type === 'directory', isSymbolicLink: () => n.type === 'link',
      nlink: n.nlink ?? 1, size: n.data?.length ?? 0, dev: 1, ino: n.ino, mode: 420, mtimeMs: 1, ctimeMs: 1 };
  }
  readFileSync(file) { return Buffer.from(this.node(file).data); }
  realpathSync(file) {
    const n = this.node(file);
    if (n.realpath) return n.realpath;
    if (n.type === 'link') return this.realpathSync(n.target);
    return path.win32.resolve(file);
  }
  readlinkSync(file) { return this.node(file).target; }
  readdirSync(file) {
    return [...this.nodes.keys()].filter(p => key(path.win32.dirname(p)) === key(file) && p !== key(file)).map(p => path.win32.basename(p));
  }
  mkdirSync(file) { this.writes.push(['mkdir', file]); if (this.nodes.has(key(file))) throw Object.assign(Error('EEXIST'), { code: 'EEXIST' }); this.directory(file); }
  openSync(file, flags) { this.writes.push(['open', file, flags]); if (this.nodes.has(key(file))) throw Object.assign(Error('EEXIST'), { code: 'EEXIST' }); this.file(file, Buffer.alloc(0)); return file; }
  writeFileSync(file, data, options) { this.writes.push(['write', file, options]); this.file(file, data); }
  closeSync() {}
  symlinkSync(target, file, type) { this.writes.push(['symlink', target, file, type]); this.link(file, target); }
}
function blobFixture(extra = {}) {
  const data = Buffer.from('approved offline fixture\n');
  const expectedSha512 = hash(data, 'sha512');
  const blob = `${main}/.pnpm-store/v11/files/${expectedSha512.slice(0, 2)}/${expectedSha512.slice(2)}`;
  const row = { blob, expectedBytes: data.length, expectedSha512, rawSha256: hash(data, 'sha256'), ...extra };
  return { io: new MemoryIO().file(blob, data), row, data };
}

test('the fixed v2 raw plan is accepted without executing its package code', () => {
  assert.deepEqual(fn('validateRawPlan')(raw), plan);
});
test('raw plan alteration and v1 bytes are rejected before interpretation', () => {
  rejection('validateRawPlan', [Buffer.concat([raw, Buffer.from('\n')])], 'FIXED_PLAN_RAW_SHA');
  rejection('validateRawPlan', [Buffer.from('{"schemaVersion":1}')], 'FIXED_PLAN_RAW_SHA');
});
test('the approved policy has exactly 14 packages, 765 files, 73 dirs and 11 new aliases', () => {
  const spec = fn('validatePolicy')(plan, lock);
  assert.equal(spec.rows.length, 765); assert.equal(spec.newDirectories.length, 73); assert.equal(spec.aliases.length, 11);
});
test('raw lock drift is rejected even if its package text looks unchanged', () => {
  rejection('validatePolicy', [plan, Buffer.concat([lock, Buffer.from('\n')])], 'LOCK_RAW_SHA');
});
test('lock integrity must occur in the exact package block and packages section', () => {
  const get = fn('lockedIntegrity');
  const integrity = 'sha512-' + Buffer.alloc(64, 1).toString('base64');
  assert.equal(get(`packages:\n  'a@1.0.0':\n    resolution: {integrity: ${integrity}}\nsnapshots:\n`, 'a', '1.0.0'), integrity);
  for (const text of [
    `packages:\n  'other@1.0.0':\n    resolution: {integrity: ${integrity}}\nsnapshots:\n  'a@1.0.0':\n`,
    `packages:\n  'a@1.0.0':\n    engines: {}\n  'other@1.0.0':\n    resolution: {integrity: ${integrity}}\nsnapshots:\n`,
    `packages:\n  'a@1.0.0':\n    resolution: {integrity: ${integrity}}\n  'a@1.0.0':\n    resolution: {integrity: ${integrity}}\nsnapshots:\n`,
  ]) assert.throws(() => get(text, 'a', '1.0.0'), /LOCK_PACKAGE_BLOCK/);
});
test('wrong cache key, package version and per-store membership are rejected', () => {
  for (const mutate of [p => p.recoveryPackages[0].stores[1].indexKey += 'x', p => p.recoveryPackages[0].version = '0.0.0', p => p.recoveryPackages[0].stores[1].files.pop()]) {
    const p = clone(); mutate(p); rejection('validatePolicy', [p, lock], 'CACHE_|LOCK_|PACKAGE_');
  }
});
test('counts, duplicate paths and partial existing target members cannot alter the approved copy set', () => {
  for (const mutate of [p => p.fileCount--, p => p.newDirectories[1] = p.newDirectories[0], p => p.recoveryPackages[0].files[0].targetState = 'matching', p => p.recoveryPackages[0].files[0].target = p.recoveryPackages[0].files[1].target]) {
    const p = clone(); mutate(p); rejection('validatePolicy', [p, lock], 'COUNT|DUPLICATE|MISSING|TARGET');
  }
});
test('lexical traversal, streams, source-root and prefix-sibling outputs are rejected', () => {
  for (const target of [`${pnpm}/../escape`, `${pnpm}-evil/package`, `${pnpm}/a:stream`, 'E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件/node_modules/.pnpm/a']) {
    const p = clone(); p.newDirectories[0] = target; rejection('validatePolicy', [p, lock], 'PATH_|TARGET_');
  }
});
test('new alias target and cache blob must stay in their separately approved roots', () => {
  for (const mutate of [p => p.missingRuntimeAliases[0].target = 'E:/elsewhere/pkg', p => p.recoveryPackages[0].stores[0].files[0].blob = `${main}/pnpm-lock.yaml`]) {
    const p = clone(); mutate(p); rejection('validatePolicy', [p, lock], 'PATH_|TARGET_|CACHE_|BLOB_');
  }
});
test('the CLI permits one explicit fixed mode and no paths, retry flags or extra arguments', () => {
  const parse = fn('parseArgs');
  assert.equal(parse(['--check']), 'check'); assert.equal(parse(['--apply']), 'apply');
  for (const args of [[], ['--check', '--apply'], ['--apply', '--force'], ['--plan', planPath], ['--check', '--output', receipt]]) assert.throws(() => parse(args), /EXPLICIT_FIXED_MODE/);
});
test('a correct private cache blob passes both digests and byte-size checks', () => {
  const { io, row, data } = blobFixture(); assert.deepEqual(fn('verifyBlob')(io, row), data); assert.deepEqual(io.writes, []);
});
test('cache content, byte size, SHA512 and SHA256 drift each reject', () => {
  for (const mutate of [f => f.io.file(f.row.blob, Buffer.from('corrupt')), f => f.row.expectedBytes++, f => f.row.expectedSha512 = '0'.repeat(128), f => f.row.rawSha256 = '0'.repeat(64)]) {
    const f = blobFixture(); mutate(f); rejection('verifyBlob', [f.io, f.row], 'BLOB_|FILE_'); assert.deepEqual(f.io.writes, []);
  }
});
test('the locked executable blob uses its approved -exec cache suffix without executing it', () => {
  const f = blobFixture(); f.row.mode = 493; f.row.blob += '-exec'; f.io.file(f.row.blob, f.data);
  assert.deepEqual(fn('verifyBlob')(f.io, f.row), f.data);
  const bad = { ...f.row, mode: 420 }; rejection('verifyBlob', [f.io, bad], 'BLOB_SOURCE_PATH');
});
test('source symlink, hardlink, linked ancestor and realpath escape reject without writes', () => {
  for (const mutate of [
    f => f.io.link(f.row.blob, 'E:/outside/blob'),
    f => f.io.node(f.row.blob).nlink = 2,
    f => f.io.link(path.win32.dirname(f.row.blob), 'E:/outside'),
    f => f.io.node(path.win32.dirname(f.row.blob)).realpath = 'E:/outside',
  ]) { const f = blobFixture(); mutate(f); rejection('verifyBlob', [f.io, f.row], 'PLAIN_|REALPATH_|FILE_'); assert.deepEqual(f.io.writes, []); }
});
test('an existing empty plain package directory is allowed', () => {
  const target = `${pnpm}/fixture@1/node_modules/fixture`; const io = new MemoryIO().directory(`${target}/empty`);
  assert.deepEqual(fn('verifyEmptyTarget')(io, target).files, []); assert.deepEqual(io.writes, []);
});
test('extra file, junction, linked child and hardlinked file reject in a target package', () => {
  const target = `${pnpm}/fixture@1/node_modules/fixture`;
  for (const prepare of [io => io.file(`${target}/extra`), io => io.link(target, 'E:/outside'), io => io.link(`${target}/child`, 'E:/outside'), io => io.file(`${target}/extra`, Buffer.from('x'), { nlink: 2 })]) {
    const io = new MemoryIO().directory(target); prepare(io); rejection('verifyEmptyTarget', [io, target], 'TARGET_|PLAIN_|FILE_'); assert.deepEqual(io.writes, []);
  }
});
test('receipt must be absent and every existing parent plain with its canonical realpath', () => {
  const guard = fn('assertReceiptFresh'); const io = new MemoryIO().directory(record); assert.equal(guard(io), true);
  for (const prepare of [i => i.file(receipt), i => i.link(receipt, 'E:/outside/receipt'), i => i.link(record, 'E:/outside'), i => i.node(record).realpath = 'E:/outside']) {
    const bad = new MemoryIO().directory(record); prepare(bad); assert.throws(() => guard(bad), /RECEIPT_|PLAIN_|REALPATH_/); assert.deepEqual(bad.writes, []);
  }
});
test('only an absent approved new alias may be created, never an existing file or dangling link', () => {
  const alias = { path: `${pnpm}/owner@1/node_modules/dep`, target: `${pnpm}/dep@1/node_modules/dep`, state: 'missing' };
  const verify = fn('verifyAlias'); const io = new MemoryIO().directory(path.win32.dirname(alias.path));
  assert.equal(verify(io, alias, false), null);
  for (const prepare of [i => i.file(alias.path), i => i.link(alias.path, 'E:/outside/missing')]) {
    const bad = new MemoryIO().directory(path.win32.dirname(alias.path)); prepare(bad); assert.throws(() => verify(bad, alias, false), /ALIAS_ALREADY_EXISTS/);
  }
});
test('existing junction preserves its literal target and refuses another main-root location', () => {
  const alias = { path: `${pnpm}/owner@1/node_modules/dep`, target: `${pnpm}/dep@1/node_modules/dep`, actualLink: `${pnpm}/dep@1/node_modules/dep` };
  const verify = fn('verifyAlias'); const io = new MemoryIO().directory(alias.target).link(alias.path, alias.actualLink);
  const snapshot = verify(io, alias, true); assert.equal(snapshot.link, alias.actualLink);
  io.link(alias.path, `${pnpm}/other@1/node_modules/dep`); assert.throws(() => verify(io, alias, true), /ALIAS_LINK_CHANGED/);
});
test('post-copy tree demands the exact expected files, bytes, digests and private links', () => {
  const target = `${pnpm}/fixture@1/node_modules/fixture`, data = Buffer.from('post fixture');
  const rows = [{ relative: 'index.js', target: `${target}/index.js`, expectedBytes: data.length, expectedSha512: hash(data, 'sha512'), rawSha256: hash(data, 'sha256') }];
  const verify = fn('verifyPackageTree'); const io = new MemoryIO().file(rows[0].target, data);
  assert.equal(verify(io, target, rows).length, 1);
  for (const prepare of [i => i.file(`${target}/extra.js`), i => i.file(rows[0].target, Buffer.from('wrong')), i => i.node(rows[0].target).nlink = 2]) {
    const bad = new MemoryIO().file(rows[0].target, data); prepare(bad); assert.throws(() => verify(bad, target, rows), /TARGET_|BLOB_|FILE_/);
  }
});
function preservedFixture() {
  const official = structuredClone(plan.alreadyCompletePreserve[0]), io = new MemoryIO();
  for (const row of official.files) {
    const data = Buffer.from(`published fixture ${row.relative}\n`);
    row.bytes = data.length; row.sha512 = hash(data, 'sha512'); io.file(row.target, data);
  }
  const shims = ['node_modules/.bin/browserslist', 'node_modules/.bin/browserslist.cmd', 'node_modules/.bin/browserslist.ps1'];
  for (const relative of shims) io.file(path.win32.join(official.target, relative), Buffer.from(`locally generated ${relative}\n`));
  return { official, io, shims };
}
test('the unique preserved update package accepts its 8 published files plus exactly the 3 generated shims', () => {
  const verify = fn('verifyPreservedPackage'), { io, official, shims } = preservedFixture();
  const snapshot = verify(io, official);
  assert.equal(snapshot.published.length, 8); assert.deepEqual(snapshot.generated.map(row => row.relative).sort(), shims.sort());
  for (const row of snapshot.generated) {
    const data = io.readFileSync(row.path);
    assert.equal(row.bytes, data.length); assert.equal(row.rawSha256, hash(data, 'sha256')); assert.equal(row.sha512, hash(data, 'sha512'));
    assert.equal(row.provenance, 'LOCAL_INSTALLATION_GENERATED_FILE_NOT_CACHE_PAYLOAD'); assert.equal(row.identity.nlink, 1);
  }
  assert.deepEqual(verify(io, official, snapshot), snapshot); assert.deepEqual(io.writes, []);
});
test('unknown preserved extras, shim links and hardlinks still reject', () => {
  const verify = fn('verifyPreservedPackage');
  for (const mutate of [
    f => f.io.file(path.win32.join(f.official.target, 'node_modules/.bin/unknown.cmd')),
    f => f.io.link(path.win32.join(f.official.target, f.shims[0]), 'E:/outside/shim'),
    f => f.io.node(path.win32.join(f.official.target, f.shims[1])).nlink = 2,
  ]) { const f = preservedFixture(); mutate(f); assert.throws(() => verify(f.io, f.official), /PRESERVED_|PLAIN_|FILE_/); assert.deepEqual(f.io.writes, []); }
});
test('published proof drift and any generated shim content, identity or membership change reject after admission', () => {
  const verify = fn('verifyPreservedPackage');
  for (const mutate of [
    f => f.io.file(f.official.files[0].target, Buffer.from('published corruption')),
    f => f.io.file(path.win32.join(f.official.target, f.shims[0]), Buffer.from('shim changed')),
    f => f.io.node(path.win32.join(f.official.target, f.shims[1])).ino++,
    f => f.io.nodes.delete(key(path.win32.join(f.official.target, f.shims[2]))),
  ]) { const f = preservedFixture(), before = verify(f.io, f.official); mutate(f); assert.throws(() => verify(f.io, f.official, before), /PRESERVED_|BLOB_/); assert.deepEqual(f.io.writes, []); }
});
test('the generated shim exception is restricted to the unique preserved package and never recovery targets', () => {
  const verify = fn('verifyPreservedPackage'), f = preservedFixture();
  assert.throws(() => verify(f.io, { ...f.official, instance: '@babel/core@7.29.7' }), /PRESERVED_FIXED_PACKAGE/);
  const generic = fn('verifyPackageTree'); assert.throws(() => generic(f.io, f.official.target, f.official.files), /TARGET_EXACT_FILE_SET/);
});
test('direct apply and check each reject altered fixed-plan bytes before any output', () => {
  for (const mode of ['apply', 'check']) {
    const run = fn(mode); const io = new MemoryIO().directory(record).file(planPath, Buffer.concat([raw, Buffer.from('\n')]));
    assert.throws(() => run({ io }), /FIXED_PLAN_RAW_SHA/); assert.deepEqual(io.writes, []);
  }
});
test('direct API reentry rejects an existing receipt before creating package files or aliases', () => {
  for (const mode of ['apply', 'check']) {
    const run = fn(mode); const io = new MemoryIO().directory(record).file(planPath, raw).file(receipt, Buffer.from('prior failed attempt'));
    assert.throws(() => run({ io }), /RECEIPT_ALREADY_EXISTS/); assert.deepEqual(io.writes, []);
  }
});
test('import has no execution, package imports, subprocesses, network or implicit check', () => {
  assert.equal(typeof api.apply, 'function'); assert.equal(typeof api.check, 'function');
  const source = fs.readFileSync(new URL('./restore-locked-build-deps.mjs', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/^import .* from ['"]([^'"]+)['"]/gmu)].map(match => match[1]);
  assert.deepEqual(imports.sort(), ['node:assert/strict', 'node:crypto', 'node:fs', 'node:path', 'node:url']);
  assert.doesNotMatch(source, /\bimport\s*\(|\b(?:fetch|require|eval)\s*\(/u);
  assert.equal(fileURLToPath(new URL('./restore-locked-build-deps.mjs', import.meta.url)).endsWith('restore-locked-build-deps.mjs'), true);
});
