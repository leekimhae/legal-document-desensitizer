import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile, readdir, lstat, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import * as policy from '../../tools/wb08/vm-full-batch/policy.mjs';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const mainSource = () => readFileSync(new URL('../../tools/wb08/vm-full-batch/main.mjs', import.meta.url), 'utf8');
function manifest(extra = {}) {
  return { schemaVersion: 1, task: policy.SCOPE.task, runId: id(90), sourceCommit: policy.SCOPE.sourceCommit,
    candidateZipSha256: policy.SCOPE.candidateZipSha256, softwareManifestSha256: policy.SCOPE.softwareManifestSha256,
    scanSha256: policy.SCOPE.scanSha256, attemptBudget: 1, phase: 'import-parse-only', inputs: policy.MATERIALS.map(row => ({ ...row })),
    hostBudgetReceiptPath: 'C:\\proof\\budget.json', hostBudgetReceiptSha256: 'c'.repeat(64),
    deadlines: { startupMs: 1000, actionMs: 1000, positiveBatchMs: 1000, negativeBatchMs: 1000, shutdownMs: 1000 },
    driverFiles: Object.fromEntries(policy.OWN_FILES.map(name => [name, 'a'.repeat(64)])),
    prerequisites: { ...structuredClone(policy.PREREQUISITES),
      network: { path: 'C:\\proof\\network.json', sha256: 'b'.repeat(64), declaredStatus: 'NETWORK_UNVERIFIED' } }, ...extra };
}
const receipt = extra => ({ schemaVersion: 1, runId: id(90), candidateZipSha256: policy.SCOPE.candidateZipSha256,
  scanSha256: policy.SCOPE.scanSha256, consumedBeforeLaunch: true, ...extra });

test('five-attempt manifest retains one launch per run and only accepts paired integer attempts 2 through 5', () => {
  assert.equal(policy.validateRunManifest(manifest()).attemptLimit, undefined);
  for (let attemptNumber = 2; attemptNumber <= 5; attemptNumber++) {
    assert.equal(policy.validateRunManifest(manifest({ attemptLimit: 5, attemptNumber })).attemptNumber, attemptNumber);
  }
  for (const extra of [{ attemptLimit: 5 }, { attemptNumber: 2 }, { attemptLimit: undefined }, { attemptNumber: undefined },
    { attemptLimit: null, attemptNumber: null }, { attemptLimit: 6, attemptNumber: 2 }, { attemptLimit: '5', attemptNumber: 2 },
    ...[0, 1, 6, 2.5, '2', NaN].map(attemptNumber => ({ attemptLimit: 5, attemptNumber })),
    { attemptLimit: 5, attemptNumber: 2, attemptBudget: 2 }]) {
    assert.throws(() => policy.validateRunManifest(manifest(extra)), JSON.stringify(extra));
  }
});

test('five-attempt receipt must match both authorization fields and cannot upgrade a legacy manifest', () => {
  const fields = { attemptLimit: 5, attemptNumber: 2 }, current = manifest(fields);
  assert.equal(policy.validateHostBudgetReceipt(receipt(), manifest()).consumedBeforeLaunch, true);
  assert.equal(policy.validateHostBudgetReceipt(receipt(fields), current).attemptNumber, 2);
  for (const wrong of [{}, { attemptLimit: 5 }, { attemptNumber: 2 }, { attemptLimit: 4, attemptNumber: 2 },
    { attemptLimit: 5, attemptNumber: 3 }, { attemptLimit: 5, attemptNumber: '2' }]) {
    assert.throws(() => policy.validateHostBudgetReceipt(receipt(wrong), current));
  }
  assert.throws(() => policy.validateHostBudgetReceipt(receipt(fields), manifest()));
});

test('fixed scan marker paths preserve legacy and cannot be reset with a different run UUID', () => {
  assert.equal(typeof policy.scanReservationPaths, 'function');
  assert.deepEqual(policy.scanReservationPaths(manifest()), {
    positive: policy.SCOPE.oncePath, negative: policy.SCOPE.oncePath + '.negative' });
  for (let attemptNumber = 2; attemptNumber <= 5; attemptNumber++) {
    const current = manifest({ attemptLimit: 5, attemptNumber });
    const base = policy.SCOPE.oncePath + '.attempt-0' + attemptNumber;
    assert.deepEqual(policy.scanReservationPaths(current), { positive: base, negative: base + '.negative' });
    assert.deepEqual(policy.scanReservationPaths({ ...current, runId: id(95) }), policy.scanReservationPaths(current));
  }
  for (const extra of [{ attemptLimit: 5 }, { attemptNumber: 2 }, { attemptLimit: 5, attemptNumber: 6 }]) {
    assert.throws(() => policy.scanReservationPaths(manifest(extra)));
  }
});

test('positive marker evidence binds its numbered attempt while legacy evidence keeps its original shape', () => {
  const imported = policy.MATERIALS.filter(row => row.group === 'positive').map((row, i) => ({ ...row, materialId: id(i + 1) }));
  const legacy = policy.markerRecord(manifest(), id(50), imported);
  assert.equal(Object.hasOwn(legacy, 'attemptNumber'), false);
  const current = policy.markerRecord(manifest({ attemptLimit: 5, attemptNumber: 2 }), id(50), imported);
  assert.equal(current.attemptLimit, 5); assert.equal(current.attemptNumber, 2);
});

test('preboot accepts only explicitly empty plain known runtime directories and refuses owned case UUIDs too', () => {
  const entries = policy.PRODUCTION_RUNTIME_DIRECTORIES.map(name => ({ name, directory: true, reparse: false, immediateChildren: 0 }));
  assert.equal(policy.validateWorkspaceEntries(entries, [], false), entries);
  for (const change of [{ immediateChildren: 1 }, { immediateChildren: -1 }, { immediateChildren: undefined },
    { immediateChildren: '0' }, { immediateChildren: null }, { directory: false }, { reparse: true },
    { name: '.unknown-runtime' }, { name: id(50) }]) {
    assert.throws(() => policy.validateWorkspaceEntries([{ ...entries[0], ...change }], [id(50)], false));
  }
  const postboot = [...entries.map(({ immediateChildren: _immediateChildren, ...row }) => row), { name: id(50), directory: true, reparse: false }];
  assert.equal(policy.validateWorkspaceEntries(postboot, [id(50)], true), postboot);
});

function extractFunction(name, nextName) {
  const source = mainSource();
  const start = source.indexOf('async function ' + name + '('), end = source.indexOf('\n' + nextName, start);
  assert.ok(start >= 0 && end > start, 'bounded main function extraction');
  return source.slice(start, end);
}
async function fixture() {
  const parent = resolve('.task-work'); await mkdir(parent, { recursive: true });
  return mkdtemp(join(parent, 'wb08-five-attempt-guest-'));
}
function runFreshness(root, afterProductionBoot = false, overrides = {}) {
  const body = extractFunction('freshness', 'async function tokenProof');
  const env = { assert, internalRoot: () => root, readdir, realpath, samePath: policy.samePath, join, lstat,
    validateWorkspaceEntries: policy.validateWorkspaceEntries, PRODUCTION_RUNTIME_DIRECTORIES: policy.PRODUCTION_RUNTIME_DIRECTORIES,
    ownedWorkspaces: new Set([id(50)]), productionBootLoaded: afterProductionBoot, emptyOrMissing: async () => true, SCOPE: policy.SCOPE, ...overrides };
  return new Function(...Object.keys(env), body + '\nreturn freshness("positive");')(...Object.values(env));
}
test('main enumerates real immediate children before accepting a known empty runtime directory', async () => {
  const root = await fixture();
  for (const name of policy.PRODUCTION_RUNTIME_DIRECTORIES) await mkdir(join(root, name));
  await runFreshness(root);
  await writeFile(join(root, '.mineru-runtime', 'residue.json'), '{}');
  await assert.rejects(runFreshness(root), /PREEXISTING_WORKSPACE_OR_CREATION_RESIDUE/u);
  await runFreshness(root, true);
});
test('main preboot refuses unknown directories, files, junctions and old case directories', async () => {
  for (const kind of ['unknown', 'file', 'junction', 'old-case']) {
    const root = await fixture();
    if (kind === 'file') await writeFile(join(root, '.sidecar-runtime'), '');
    else if (kind === 'junction') await mkdir(join(root, '.sidecar-runtime'));
    else await mkdir(join(root, kind === 'old-case' ? id(50) : '.unknown-runtime'));
    const overrides = kind === 'junction' ? { lstat: async () => ({ isDirectory: () => true, isSymbolicLink: () => true }) } : {};
    await assert.rejects(runFreshness(root, false, overrides), undefined, kind);
  }
});

test('main marker admission, exclusive reservation and click guard all use the same numbered paths', async () => {
  const current = manifest({ attemptLimit: 5, attemptNumber: 2 }), paths = policy.scanReservationPaths?.(current);
  assert.ok(paths, 'numbered scan paths are required');
  const source = mainSource();
  assert.doesNotMatch(source, /SCOPE\.oncePath/u, 'no legacy-only marker access remains in main');
  assert.match(source, /scanReservationPaths\(manifest\)/u);
  const records = [], stored = new Map();
  const env = { manifest: current, scanReservationPaths: policy.scanReservationPaths, reservationPaths: paths,
    open: async (path, flags) => {
      assert.equal(flags, 'wx'); assert.ok(Object.values(paths).includes(path));
      if (stored.has(path)) throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
      stored.set(path, null);
      return { writeFile: async bytes => stored.set(path, JSON.parse(bytes)), sync: async () => {}, close: async () => {} };
    }, record: (event, value) => records.push({ event, ...value }), clock: () => ({ utc: 'fixed', monotonicMs: 0 }) };
  const reserve = new Function(...Object.keys(env), extractFunction('reserve', 'function port') + '\nreturn reserve;')(...Object.values(env));
  await reserve('positive', { runId: current.runId });
  await reserve('negative', { runId: current.runId });
  await assert.rejects(reserve('positive', { runId: id(91) }), /EEXIST/u);
  for (const group of ['positive', 'negative']) {
    const value = stored.get(paths[group]); assert.equal(value.attemptLimit, 5); assert.equal(value.attemptNumber, 2);
    assert.equal(records.find(row => row.group === group).path, paths[group]);
  }
});
