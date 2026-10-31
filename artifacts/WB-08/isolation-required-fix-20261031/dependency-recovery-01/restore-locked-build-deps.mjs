import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const win = path.win32;
const MAIN = 'E:/CodexData/Projects/2026案件脱敏软件';
const PNPM = `${MAIN}/node_modules/.pnpm`;
const RECORD = `${MAIN}/artifacts/WB-08/isolation-required-fix-20261031/dependency-recovery-01`;
const PLAN = `${RECORD}/babel-recovery-plan.v2.json`;
const RECEIPT = `${RECORD}/restore-v2.json`;
const PLAN_SHA = 'b1913ac277ee90c897d78e4b04e7df41d77c454ff5e354b99e6e673df5844bc1';
const LOCK_SHA = 'a0de3785e690f41690b3ce96111f7eecefc2ce2772510d9d083918dbab23b2c7';
const STORES = [`${MAIN}/.pnpm-store/v11`, 'C:/Users/29628/AppData/Local/pnpm/store/v11'];
const DESKTOP_ALIAS = 'C:/Users/29628/Desktop/2026案件脱敏软件';
const sha = (bytes, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex');
const requireThat = (condition, code) => { if (!condition) throw Error(code); };
const canon = value => win.resolve(value).replaceAll('\\', '/').toLowerCase();
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && canon(a) === canon(b);
const within = (base, file) => same(base, file) || canon(file).startsWith(`${canon(base)}/`);
const identity = stat => Object.fromEntries(['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeMs', 'ctimeMs'].map(k => [k, stat[k]]));
const absentError = error => error.code === 'ENOENT';
function statOrNull(io, file) { try { return io.lstatSync(file); } catch (error) { if (absentError(error)) return null; throw error; } }
function safeAbsolute(value) {
  requireThat(typeof value === 'string' && /^[A-Za-z]:[\\/]/u.test(value), 'PATH_ABSOLUTE');
  const parts = value.slice(3).split(/[\\/]/u);
  requireThat(parts.every(p => p && p !== '.' && p !== '..' && !/[<>:"|?*\x00-\x1f]/u.test(p) && !/[ .]$/u.test(p) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(p)), 'PATH_COMPONENT');
  return value;
}
function targetPath(value) { safeAbsolute(value); requireThat(within(PNPM, value) && !same(PNPM, value), 'TARGET_ROOT'); return value; }
function relativePath(value) {
  requireThat(typeof value === 'string' && !value.includes('\\') && value.split('/').every(p => p && p !== '.' && p !== '..' && !/[<>:"|?*\x00-\x1f]/u.test(p) && !/[ .]$/u.test(p)), 'PATH_RELATIVE');
  return value;
}
function unique(items, code) { requireThat(new Set(items.map(canon)).size === items.length, code); }
function encodedInstance(instance) { return instance.replace(/\)$/u, '').replaceAll('/', '+').replace(/[()]/gu, '_'); }
function packageTarget(instance, name) { return win.join(PNPM, encodedInstance(instance), 'node_modules', name); }
function blobPath(root, row) { return win.join(root, 'files', row.expectedSha512.slice(0, 2), row.expectedSha512.slice(2) + ((row.mode ?? 420) & 0o111 ? '-exec' : '')); }

export function validateRawPlan(raw) {
  requireThat(Buffer.isBuffer(raw) && sha(raw) === PLAN_SHA, 'FIXED_PLAN_RAW_SHA');
  return JSON.parse(raw.toString('utf8'));
}
export function lockedIntegrity(text, name, version) {
  const lines = String(text).split(/\r?\n/u), starts = lines.flatMap((line, i) => line === 'packages:' ? [i] : []);
  requireThat(starts.length === 1, 'LOCK_PACKAGE_BLOCK');
  const start = starts[0] + 1;
  let end = lines.findIndex((line, i) => i >= start && /^\S/u.test(line)); if (end < 0) end = lines.length;
  const headers = [];
  for (let i = start; i < end; i++) { const m = /^  (?:'([^']+)'|([^\s'][^:]*)):\s*$/u.exec(lines[i]); if (m) headers.push({ key: m[1] ?? m[2], line: i }); }
  const matching = headers.filter(h => h.key === `${name}@${version}`);
  requireThat(matching.length === 1, 'LOCK_PACKAGE_BLOCK');
  const index = headers.indexOf(matching[0]), stop = headers[index + 1]?.line ?? end;
  const found = lines.slice(matching[0].line + 1, stop).flatMap(line => {
    const m = /^    resolution: \{integrity: (sha512-[A-Za-z0-9+/]+=*)\}\s*$/u.exec(line); return m ? [m[1]] : [];
  });
  requireThat(found.length === 1, 'LOCK_PACKAGE_BLOCK'); return found[0];
}
export function validatePolicy(plan, lock) {
  requireThat(sha(lock) === LOCK_SHA && plan.lock?.rawSha256 === LOCK_SHA && same(plan.lock.path, `${MAIN}/pnpm-lock.yaml`), 'LOCK_RAW_SHA');
  requireThat(plan.schemaVersion === 1 && plan.status === 'READ_ONLY_BABEL_RUNTIME_RECOVERY_PLAN_V2_ONLY' && plan.rootPackage === '@babel/core@7.29.7', 'FIXED_PLAN_POLICY');
  requireThat(plan.packageCount === 14 && plan.recoveryPackages.length === 14 && plan.fileCount === 765 && plan.copyFileCount === 765 && plan.totalBytes === 8145858 && plan.copyBytes === 8145858, 'PLAN_COUNT');
  requireThat(plan.newDirectories.length === 73 && plan.missingRuntimeAliases.length === 11 && plan.existingRuntimeAliases.length === 54 && plan.ownerJunctions.length === 2 && plan.aliasConflicts.length === 0, 'PLAN_COUNT');
  const rows = [], roots = [], closureTargets = new Set(plan.checkedRuntimeClosure.map(p => canon(targetPath(p.target))));
  requireThat(plan.checkedRuntimeClosure.length === 39 && closureTargets.size === 39, 'CLOSURE_COUNT');
  for (const pkg of plan.recoveryPackages) {
    requireThat(pkg.instance === `${pkg.name}@${pkg.lockedVersion}` && pkg.lockedVersion.split('(')[0] === pkg.version, 'PACKAGE_VERSION');
    requireThat(lockedIntegrity(lock, pkg.name, pkg.version) === pkg.lockedIntegrity, 'LOCK_PACKAGE_INTEGRITY');
    targetPath(pkg.target); requireThat(same(pkg.target, packageTarget(pkg.instance, pkg.name)) && closureTargets.has(canon(pkg.target)), 'PACKAGE_TARGET');
    roots.push(pkg.target);
    requireThat(pkg.fileCount === pkg.files.length && pkg.copyFileCount === pkg.fileCount && pkg.totalBytes === pkg.files.reduce((n, f) => n + f.expectedBytes, 0) && pkg.copyBytes === pkg.totalBytes, 'PACKAGE_COUNT');
    requireThat(pkg.stores.length === 2 && pkg.stores.every((s, i) => same(s.root, STORES[i])), 'CACHE_ROOTS');
    unique(pkg.files.map(f => f.target), 'DUPLICATE_TARGET');
    const byRelative = new Map();
    for (const row of pkg.files) {
      relativePath(row.relative); targetPath(row.target);
      requireThat(same(row.target, win.join(pkg.target, row.relative)), 'PACKAGE_MEMBER_TARGET');
      requireThat(row.targetState === 'missing' && [420, 436, 493].includes(row.mode) && Number.isSafeInteger(row.expectedBytes) && row.expectedBytes >= 0 && /^[a-f0-9]{128}$/u.test(row.expectedSha512) && /^[a-f0-9]{64}$/u.test(row.rawSha256), 'MEMBER_MISSING_OR_PROOF');
      requireThat(!byRelative.has(row.relative), 'DUPLICATE_MEMBER'); byRelative.set(row.relative, row); rows.push(row);
    }
    for (const [index, store] of pkg.stores.entries()) {
      requireThat(store.complete === true && store.indexKey === `${pkg.lockedIntegrity}\t${pkg.name}@${pkg.version}` && Number.isSafeInteger(store.indexEntryBytes) && store.indexEntryBytes > 0 && /^[a-f0-9]{64}$/u.test(store.indexEntrySha256), 'CACHE_INDEX_ASSOCIATION');
      requireThat(store.files.length === pkg.files.length, 'CACHE_MEMBER_COUNT');
      const names = new Set();
      for (const proof of store.files) {
        const row = byRelative.get(proof.relative); requireThat(row && !names.has(proof.relative), 'CACHE_MEMBER_SET'); names.add(proof.relative);
        requireThat(proof.expectedBytes === row.expectedBytes && proof.expectedSha512 === row.expectedSha512 && proof.rawSha256 === row.rawSha256 && proof.mode === row.mode && proof.matches === true && proof.exists === true && proof.sourceNlink === 1, 'CACHE_MEMBER_PROOF');
        const blob = blobPath(STORES[index], row);
        safeAbsolute(proof.blob); requireThat(same(proof.blob, blob), 'BLOB_SOURCE_PATH');
        if (index === 0) requireThat(same(row.blob, proof.blob), 'BLOB_SELECTED_SOURCE');
      }
    }
    requireThat(same(pkg.packageJsonSource, byRelative.get('package.json')?.blob), 'PACKAGE_JSON_SOURCE');
  }
  unique(roots, 'DUPLICATE_PACKAGE_TARGET'); unique(rows.map(f => f.target), 'DUPLICATE_TARGET');
  requireThat(rows.length === 765 && rows.reduce((n, r) => n + r.expectedBytes, 0) === 8145858, 'TOTAL_COUNT');
  const aliases = plan.missingRuntimeAliases;
  for (const alias of [...aliases, ...plan.existingRuntimeAliases]) {
    targetPath(alias.path); targetPath(alias.target);
    requireThat(same(alias.path, win.join(PNPM, encodedInstance(alias.owner), 'node_modules', alias.name)) && closureTargets.has(canon(alias.target)), 'ALIAS_TARGET_ASSOCIATION');
  }
  requireThat(aliases.every(a => a.state === 'missing' && a.actualLink === null) && plan.existingRuntimeAliases.every(a => a.state === 'existing-junction' && typeof a.actualLink === 'string'), 'ALIAS_STATE');
  unique([...aliases, ...plan.existingRuntimeAliases].map(a => a.path), 'DUPLICATE_ALIAS');
  const preservedLinks = [...plan.existingRuntimeAliases, ...plan.ownerJunctions.map(a => ({ path: a.path, target: a.intendedRealpath, actualLink: a.target }))];
  for (const alias of preservedLinks) { targetPath(alias.path); targetPath(alias.target); requireThat(typeof alias.actualLink === 'string', 'ALIAS_LITERAL'); }
  const newDirectories = plan.newDirectories;
  unique(newDirectories, 'DUPLICATE_DIRECTORY');
  const intended = [...rows.map(f => f.target), ...aliases.map(a => a.path)];
  for (const dir of newDirectories) { targetPath(dir); requireThat(intended.some(file => within(dir, win.dirname(file))), 'TARGET_UNRELATED_DIRECTORY'); }
  requireThat(!newDirectories.some(dir => [...aliases, ...preservedLinks].some(a => same(a.path, dir))), 'DIRECTORY_ALIAS_COLLISION');
  requireThat(plan.alreadyCompletePreserve.length === 1, 'PRESERVE_COUNT');
  const preserved = plan.alreadyCompletePreserve[0];
  requireThat(preserved.instance === 'update-browserslist-db@1.3.2(browserslist@4.28.8)' && preserved.fileCount === 8 && preserved.files.length === 8 && preserved.totalBytes === 17937 && preserved.action === 'PRESERVE_ALL_EXISTING_MEMBERS', 'PRESERVE_COUNT');
  targetPath(preserved.target); requireThat(same(preserved.target, packageTarget(preserved.instance, 'update-browserslist-db')), 'PRESERVE_TARGET');
  for (const row of preserved.files) { relativePath(row.relative); targetPath(row.target); requireThat(same(row.target, win.join(preserved.target, row.relative)) && /^[a-f0-9]{128}$/u.test(row.sha512) && Number.isSafeInteger(row.bytes), 'PRESERVE_MEMBER'); }
  return { plan, rows, newDirectories, aliases, preservedLinks, preserved };
}
export function parseArgs(args) { requireThat(args.length === 1 && ['--check', '--apply'].includes(args[0]), 'EXPLICIT_FIXED_MODE'); return args[0].slice(2); }

function plainAncestors(io, file, allowMissing = false) {
  safeAbsolute(file); const chain = []; let current = win.dirname(file);
  while (true) { chain.push(current); const parent = win.dirname(current); if (same(parent, current)) break; current = parent; }
  let missing = false;
  for (const dir of chain.reverse()) {
    const stat = statOrNull(io, dir);
    if (!stat) { requireThat(allowMissing, 'PLAIN_PARENT_MISSING'); missing = true; continue; }
    requireThat(!missing && stat.isDirectory() && !stat.isSymbolicLink(), 'PLAIN_PARENT_REQUIRED');
    requireThat(same(io.realpathSync(dir), dir), 'REALPATH_PARENT_ESCAPE');
  }
}
function readPrivate(io, file) {
  plainAncestors(io, file); const before = io.lstatSync(file);
  requireThat(before.isFile() && !before.isSymbolicLink() && before.nlink === 1, 'FILE_PRIVATE_REGULAR_REQUIRED');
  requireThat(same(io.realpathSync(file), file), 'REALPATH_FILE_ESCAPE');
  const data = io.readFileSync(file); assert.deepEqual(identity(io.lstatSync(file)), identity(before), 'FILE_CHANGED_DURING_READ');
  requireThat(data.length === before.size, 'FILE_SIZE_CHANGED'); return { data, identity: identity(before) };
}
function contentProof(io, file, row) {
  const value = readPrivate(io, file), bytes = row.expectedBytes ?? row.bytes, digest = row.expectedSha512 ?? row.sha512;
  requireThat(value.data.length === bytes && sha(value.data, 'sha512') === digest && (!row.rawSha256 || sha(value.data) === row.rawSha256), 'BLOB_BYTES_OR_DIGEST');
  return value;
}
export function verifyBlob(io, row) {
  safeAbsolute(row.blob);
  requireThat(STORES.some(root => same(row.blob, blobPath(root, row))), 'BLOB_SOURCE_PATH');
  return contentProof(io, row.blob, row).data;
}
function scanTree(io, target) {
  targetPath(target); plainAncestors(io, target, true); const files = [], directories = [];
  function visit(file) {
    const stat = statOrNull(io, file); if (!stat) return;
    requireThat(!stat.isSymbolicLink(), 'PLAIN_TARGET_REQUIRED'); requireThat(same(io.realpathSync(file), file), 'REALPATH_TARGET_ESCAPE');
    if (stat.isDirectory()) {
      directories.push(file);
      for (const name of io.readdirSync(file)) { relativePath(name); requireThat(!name.includes('/'), 'PATH_DIRECTORY_MEMBER'); const child = win.join(file, name); targetPath(child); visit(child); }
    } else { requireThat(stat.isFile() && stat.nlink === 1, 'FILE_PRIVATE_REGULAR_REQUIRED'); files.push(file); }
  }
  visit(target); return { files, directories };
}
export function verifyEmptyTarget(io, target) { const tree = scanTree(io, target); requireThat(tree.files.length === 0, 'TARGET_EXISTING_FILE'); return tree; }
export function verifyPackageTree(io, target, rows) {
  const tree = scanTree(io, target);
  assert.deepEqual(tree.files.map(canon).sort(), rows.map(row => canon(row.target)).sort(), 'TARGET_EXACT_FILE_SET');
  return rows.map(row => { requireThat(within(target, row.target), 'TARGET_MEMBER_ESCAPE'); const value = contentProof(io, row.target, row); return { relative: row.relative, path: row.target, bytes: value.data.length, rawSha256: sha(value.data), sha512: sha(value.data, 'sha512'), identity: value.identity }; });
}
export function verifyPreservedPackage(io, preserved, before = null) {
  const instance = 'update-browserslist-db@1.3.2(browserslist@4.28.8)';
  requireThat(preserved.instance === instance && same(preserved.target, packageTarget(instance, 'update-browserslist-db')) && preserved.fileCount === 8 && preserved.files.length === 8, 'PRESERVED_FIXED_PACKAGE');
  const generatedNames = ['node_modules/.bin/browserslist', 'node_modules/.bin/browserslist.cmd', 'node_modules/.bin/browserslist.ps1'];
  const generatedTargets = generatedNames.map(relative => win.join(preserved.target, relative));
  const tree = scanTree(io, preserved.target);
  assert.deepEqual(tree.files.map(canon).sort(), [...preserved.files.map(row => canon(row.target)), ...generatedTargets.map(canon)].sort(), 'PRESERVED_EXACT_FILE_SET');
  const published = preserved.files.map(row => {
    requireThat(same(row.target, win.join(preserved.target, relativePath(row.relative))), 'PRESERVED_MEMBER_TARGET');
    const value = contentProof(io, row.target, row);
    return { relative: row.relative, path: row.target, bytes: value.data.length, rawSha256: sha(value.data), sha512: sha(value.data, 'sha512'), identity: value.identity };
  });
  const generated = generatedTargets.map((file, index) => {
    const value = readPrivate(io, file);
    return { relative: generatedNames[index], path: file, bytes: value.data.length, rawSha256: sha(value.data), sha512: sha(value.data, 'sha512'), identity: value.identity, provenance: 'LOCAL_INSTALLATION_GENERATED_FILE_NOT_CACHE_PAYLOAD' };
  });
  const snapshot = { published, generated };
  if (before !== null) assert.deepEqual(snapshot, before, 'PRESERVED_PACKAGE_CHANGED');
  return snapshot;
}
function logicalLink(raw) {
  const value = raw.replace(/^\\\\\?\\/u, ''); safeAbsolute(value);
  return within(DESKTOP_ALIAS, value) ? win.join(MAIN, win.relative(DESKTOP_ALIAS, value)) : value;
}
export function verifyAlias(io, alias, existing, post = false) {
  targetPath(alias.path); targetPath(alias.target); plainAncestors(io, alias.path, !post); plainAncestors(io, alias.target, !post);
  const stat = statOrNull(io, alias.path);
  if (!existing) { requireThat(stat === null, 'ALIAS_ALREADY_EXISTS'); return null; }
  requireThat(stat?.isSymbolicLink(), 'ALIAS_EXISTING_JUNCTION_REQUIRED');
  const link = io.readlinkSync(alias.path);
  if (alias.actualLink !== undefined) requireThat(link === alias.actualLink, 'ALIAS_LINK_CHANGED');
  requireThat(same(logicalLink(link), alias.target), 'ALIAS_TARGET_CHANGED');
  let realpath = null;
  try { realpath = io.realpathSync(alias.path); requireThat(same(realpath, alias.target), 'ALIAS_REALPATH_ESCAPE'); }
  catch (error) { if (post || !absentError(error)) throw error; }
  return { path: alias.path, link, identity: identity(stat), realpath };
}
export function assertReceiptFresh(io) { plainAncestors(io, RECEIPT); requireThat(statOrNull(io, RECEIPT) === null, 'RECEIPT_ALREADY_EXISTS'); return true; }
function admission(io) {
  const plan = validateRawPlan(readPrivate(io, PLAN).data); assertReceiptFresh(io);
  const lock = readPrivate(io, `${MAIN}/pnpm-lock.yaml`).data, spec = validatePolicy(plan, lock);
  for (const dir of spec.newDirectories) { plainAncestors(io, dir, true); requireThat(statOrNull(io, dir) === null, 'NEW_DIRECTORY_ALREADY_EXISTS'); }
  for (const pkg of plan.recoveryPackages) verifyEmptyTarget(io, pkg.target);
  for (const alias of spec.aliases) verifyAlias(io, alias, false);
  const preservedLinks = spec.preservedLinks.map(alias => verifyAlias(io, alias, true));
  const preservedFiles = verifyPreservedPackage(io, spec.preserved);
  const buffers = new Map(); let checkedBlobs = 0;
  for (const pkg of plan.recoveryPackages) {
    for (const [index, store] of pkg.stores.entries()) for (const row of store.files) { const data = verifyBlob(io, row); checkedBlobs++; if (index === 0) buffers.set(canon(win.join(pkg.target, row.relative)), data); }
    const metadata = JSON.parse(buffers.get(canon(win.join(pkg.target, 'package.json'))).toString('utf8'));
    requireThat(metadata.name === pkg.name && metadata.version === pkg.version, 'PACKAGE_JSON_METADATA');
  }
  requireThat(checkedBlobs === 1530 && buffers.size === 765, 'CACHE_CHECKED_COUNT');
  return { spec, buffers, preservedLinks, preservedFiles, checkedBlobs };
}
function onlyIO(options) { requireThat(options && Object.keys(options).every(k => k === 'io'), 'FIXED_API_OPTIONS'); return options.io ?? fs; }
export function check(options = {}) {
  const current = admission(onlyIO(options));
  return { status: 'CHECKED_LOCKED_BUILD_DEPS_V2_NO_WRITES', planSha256: PLAN_SHA, packages: 14, files: 765, bytes: 8145858, cacheBlobsChecked: current.checkedBlobs, directories: 73, aliases: 11, writes: 0, GCount: 0, fullCount: 0 };
}
export function apply(options = {}) {
  const io = onlyIO(options), current = admission(io), { spec, buffers } = current;
  assertReceiptFresh(io); const fd = io.openSync(RECEIPT, 'wx');
  const created = { directories: [], files: [], aliases: [] }; let result;
  try {
    for (const dir of [...spec.newDirectories].sort((a, b) => a.split(/[\\/]/u).length - b.split(/[\\/]/u).length || canon(a).localeCompare(canon(b)))) {
      plainAncestors(io, dir); requireThat(statOrNull(io, dir) === null, 'NEW_DIRECTORY_ALREADY_EXISTS'); io.mkdirSync(dir); created.directories.push(dir);
    }
    for (const row of spec.rows) {
      targetPath(row.target); plainAncestors(io, row.target); io.writeFileSync(row.target, buffers.get(canon(row.target)), { flag: 'wx', mode: row.mode }); created.files.push(row.target);
    }
    for (const alias of spec.aliases) {
      verifyAlias(io, alias, false); plainAncestors(io, alias.target); const stat = io.lstatSync(alias.target);
      requireThat(stat.isDirectory() && !stat.isSymbolicLink() && same(io.realpathSync(alias.target), alias.target), 'ALIAS_TARGET_PLAIN_REQUIRED');
      io.symlinkSync(win.resolve(alias.target), alias.path, 'junction'); created.aliases.push(alias.path);
    }
    const files = spec.plan.recoveryPackages.flatMap(pkg => verifyPackageTree(io, pkg.target, pkg.files));
    const aliases = spec.aliases.map(alias => verifyAlias(io, { path: alias.path, target: alias.target }, true, true));
    const existing = spec.preservedLinks.map(alias => verifyAlias(io, alias, true, true));
    assert.deepEqual(existing.map(({ realpath, ...rest }) => rest), current.preservedLinks.map(({ realpath, ...rest }) => rest), 'PRESERVED_ALIASES_CHANGED');
    verifyPreservedPackage(io, spec.preserved, current.preservedFiles);
    requireThat(sha(readPrivate(io, PLAN).data) === PLAN_SHA && sha(readPrivate(io, `${MAIN}/pnpm-lock.yaml`).data) === LOCK_SHA, 'POST_PLAN_OR_LOCK_CHANGED');
    result = { schemaVersion: 1, status: 'RESTORED_LOCKED_BUILD_DEPS_V2_NO_EXECUTION', planSha256: PLAN_SHA, lockSha256: LOCK_SHA, packages: 14, files, bytes: 8145858, cacheBlobsChecked: current.checkedBlobs, created, aliases, preservedLinks: existing, preservedFiles: current.preservedFiles.published, preservedInstallationGeneratedFiles: current.preservedFiles.generated, installationPerformed: false, packageCodeExecuted: false, NativeCount: 0, modelCount: 0, GCount: 0, UICount: 0, fullCount: 0 };
  } catch (error) {
    result = { schemaVersion: 1, status: 'FAILED_PARTIAL_NO_RETRY', planSha256: PLAN_SHA, message: error.message, created, installationPerformed: false, packageCodeExecuted: false, NativeCount: 0, modelCount: 0, GCount: 0, UICount: 0, fullCount: 0 };
    throw error;
  } finally {
    try { io.writeFileSync(fd, `${JSON.stringify(result, null, 2)}\n`, { encoding: 'utf8' }); } finally { io.closeSync(fd); }
  }
  return result;
}
function directInvocation() {
  if (!process.argv[1]) return false;
  try { return same(fs.realpathSync(process.argv[1]), fs.realpathSync(fileURLToPath(import.meta.url))); } catch { return false; }
}
if (directInvocation()) {
  try { const mode = parseArgs(process.argv.slice(2)), result = mode === 'check' ? check() : apply(); console.log(JSON.stringify({ status: result.status, files: typeof result.files === 'number' ? result.files : result.files.length, GCount: 0, fullCount: 0 })); }
  catch (error) { console.error(error.stack ?? String(error)); process.exitCode = 1; }
}
