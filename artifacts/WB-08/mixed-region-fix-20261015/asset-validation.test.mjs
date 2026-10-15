import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { BASELINE, BUNDLE, HERE, PATHS, PAYLOAD, PYTHON_PATHS, STAGE,
  baselineManifest, fingerprint, hash } from './asset-model.mjs';

const contract = JSON.parse(readFileSync(resolve(BUNDLE, 'repair-contract.json')));
const { raw: baselineRaw, manifest: baseline } = baselineManifest();
const baselineByPath = new Map(baseline.entries.map(row => [row.path, row]));

test('the nine payload fingerprints bind the exact T baseline after both prior applied patches', () => {
  assert.deepEqual(contract.entries.map(row => row.path), PATHS);
  assert.equal(contract.productSourceCommit, '0787366bb4c89d2cff4c26b75900e63dfad5c2c2');
  assert.equal(contract.finalized, true);
  for (const row of contract.entries) {
    assert.deepEqual(fingerprint(readFileSync(resolve(PAYLOAD, row.path))), row.next);
    assert.deepEqual(fingerprint(readFileSync(resolve(BASELINE, row.path))), row.old);
    assert.deepEqual(row.old, row.path === '便携清单.json' ? fingerprint(baselineRaw) :
      (({ bytes, sha256 }) => ({ bytes, sha256 }))(baselineByPath.get(row.path)));
  }
  assert.equal(contract.entries[0].old.sha256, 'f661210d16604856f5870a41b7dd209cc15c8e703d6cdd6d2ed5f55c84823acc');
  for (const field of ['functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(contract[field], false);
});

test('the manifest changes only the eight whitelisted payload rows and its declared byte count', () => {
  const raw = readFileSync(resolve(PAYLOAD, '便携清单.json')), next = JSON.parse(raw);
  assert.equal(next.entries.length, baseline.entries.length);
  const byPath = new Map(next.entries.map(row => [row.path, row]));
  assert.equal(byPath.size, next.entries.length);
  for (const row of baseline.entries) {
    const entry = contract.entries.find(entry => entry.path === row.path);
    assert.deepEqual(byPath.get(row.path), entry ? { ...row, ...entry.next } : row);
  }
  assert.equal(next.declaredEntries, next.entries.length + 1);
  assert.equal(next.declaredBytes, next.entries.reduce((sum, row) => sum + row.bytes, raw.length));
  assert.deepEqual({ ...next, entries: [], declaredBytes: 0 }, { ...baseline, entries: [], declaredBytes: 0 });
});

test('both compiled PE integrity tables match the payload and exact unchanged T bytes', () => {
  const union = new Map();
  for (const role of ['Sidecar', 'Mineru']) {
    const source = readFileSync(resolve(STAGE, `out/native/${role}Integrity.cs`), 'utf8');
    const binary = readFileSync(resolve(PAYLOAD, `out/native/${role}Host.exe`));
    assert.equal(binary.subarray(0, 2).toString('ascii'), 'MZ');
    const pins = [...source.matchAll(/\{"([^"\r\n]+)","([a-f0-9]{64})"\}/g)];
    assert.ok(pins.length > 10);
    for (const [, path, digest] of pins) {
      assert.ok(binary.includes(Buffer.from(path, 'utf16le')), path);
      assert.ok(binary.includes(Buffer.from(digest, 'utf16le')), digest);
      const raw = readFileSync(resolve(PYTHON_PATHS.includes(path) ? PAYLOAD : BASELINE, path));
      assert.equal(hash(raw), digest, path);
      if (union.has(path)) assert.equal(union.get(path).sha256, digest);
      union.set(path, { path, ...fingerprint(raw) });
    }
  }
  const expected = [...union.values()].filter(row => !PYTHON_PATHS.includes(row.path)).sort((a, b) => a.path.localeCompare(b.path));
  assert.equal(union.size, 67); assert.equal(expected.length, 65);
  assert.deepEqual(contract.prerequisites, expected);
  assert.deepEqual(JSON.parse(readFileSync(resolve(BUNDLE, 'repair-prerequisites.json'))), expected);
});

test('the previous NUL fix remains in all three inherited-quiet Python sources', () => {
  const worker = readFileSync(resolve(PAYLOAD, PYTHON_PATHS[0]), 'utf8');
  assert.match(worker, /from desensitizer_core\.stdio_runtime import redirect_standard_output/);
  assert.match(worker, /redirect_standard_output\(\)/);
  for (const path of ['python-core/desensitizer_core/stdio_runtime.py', 'python-core/desensitizer_core/mineru_worker.py']) {
    const old = readFileSync(resolve(BASELINE, path)), next = readFileSync(resolve(STAGE, path));
    assert.deepEqual(next, old);
  }
  const report = JSON.parse(readFileSync(resolve(HERE, 'staged-host-build.json')));
  assert.equal(report.nativeExecuted, false);
  assert.equal(report.normalBuildersUsed, true);
});
