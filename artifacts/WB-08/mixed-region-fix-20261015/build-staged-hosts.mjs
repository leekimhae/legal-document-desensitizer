import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASELINE, BUILD_PATHS, BUNDLE, HERE, PYTHON_PATHS, ROOT, STAGE,
  baselineManifest, fingerprint, hash, jsonBytes, writeNewOrEqual } from './asset-model.mjs';

const { manifest } = baselineManifest();
const composition = JSON.parse(readFileSync(resolve(HERE, 'baseline-composition.json')));
const baselineRows = new Map(manifest.entries.map(row => [row.path, row]));
for (const row of composition.selectedEntries) {
  if (row.path.startsWith('out/') || PYTHON_PATHS.includes(row.path)) continue;
  const raw = readFileSync(resolve(BASELINE, row.path));
  assert.deepEqual(fingerprint(raw), { bytes: row.bytes, sha256: row.sha256 });
  writeNewOrEqual(resolve(STAGE, row.path), raw);
}
for (const path of [...PYTHON_PATHS, ...BUILD_PATHS])
  writeNewOrEqual(resolve(STAGE, path), readFileSync(resolve(ROOT, path)));

// The builder root comes from import.meta.url. Copying the builders into the
// private source tree is essential: passing only outDir still hashes dev bytes.
for (const name of ['sidecar', 'mineru']) {
  const script = resolve(STAGE, `tools/windows/build-${name}-host.mjs`);
  const result = spawnSync(process.execPath, [script], { cwd: STAGE, encoding: 'utf8', windowsHide: true });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  process.stdout.write(result.stdout);
}

const union = new Map();
const hosts = [];
for (const role of ['Sidecar', 'Mineru']) {
  const raw = readFileSync(resolve(STAGE, `out/native/${role}Integrity.cs`), 'utf8');
  const pins = [...raw.matchAll(/\{"([^"\r\n]+)","([a-f0-9]{64})"\}/g)]
    .map(([, path, sha256]) => ({ path, sha256 }));
  assert.ok(pins.length > 10);
  assert.equal(new Set(pins.map(pin => pin.path)).size, pins.length);
  for (const pin of pins) {
    const staged = readFileSync(resolve(STAGE, pin.path));
    assert.equal(hash(staged), pin.sha256, pin.path);
    const baseline = baselineRows.get(pin.path); assert.ok(baseline, `not in T manifest: ${pin.path}`);
    if (!PYTHON_PATHS.includes(pin.path)) assert.deepEqual(fingerprint(staged),
      { bytes: baseline.bytes, sha256: baseline.sha256 }, `unapproved host pin drift: ${pin.path}`);
    if (union.has(pin.path)) assert.equal(union.get(pin.path).sha256, pin.sha256);
    union.set(pin.path, { path: pin.path, ...fingerprint(staged) });
  }
  hosts.push({ path: `out/native/${role}Host.exe`, ...fingerprint(readFileSync(resolve(STAGE, `out/native/${role}Host.exe`))), pins });
}
for (const path of PYTHON_PATHS) assert.ok(union.has(path), 'approved Python must be pinned by a normal builder');
const prerequisites = [...union.values()].filter(row => !PYTHON_PATHS.includes(row.path))
  .sort((a, b) => a.path.localeCompare(b.path));
writeNewOrEqual(resolve(BUNDLE, 'repair-prerequisites.json'), jsonBytes(prerequisites));

const sourceFiles = new Set([...PYTHON_PATHS, ...BUILD_PATHS, 'desktop/electron.vite.config.ts']);
for (const prefix of ['desktop/electron', 'desktop/shared']) {
  const walk = relative => {
    for (const entry of readdirSync(resolve(ROOT, relative), { withFileTypes: true })) {
      assert.equal(entry.isSymbolicLink(), false);
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (/\.(?:ts|tsx)$/.test(path)) sourceFiles.add(path);
    }
  }; walk(prefix);
}
const sourceSnapshot = [...sourceFiles].sort().map(path => {
  const raw = readFileSync(resolve(ROOT, path));
  return { path, ...fingerprint(raw), lfSha256: hash(Buffer.from(raw.toString('utf8').replaceAll('\r\n', '\n'))) };
});
const report = { schemaVersion: 1, scope: 'private-staging-compile-and-pin-verification',
  builderRoot: 'build-staging', normalBuildersUsed: true, nativeExecuted: false,
  rootOutNativeModified: false, hostCount: hosts.length, trustedUnionCount: union.size,
  unchangedPrerequisiteCount: prerequisites.length, hosts, sourceSnapshot,
  actualTargetRun: false, functionalAcceptance: false, distributionAllowed: false, productionReady: false };
writeNewOrEqual(resolve(HERE, 'staged-host-build.json'), jsonBytes(report));
console.log(JSON.stringify({ hostCount: hosts.length, trustedUnionCount: union.size,
  unchangedPrerequisiteCount: prerequisites.length, nativeExecuted: false }));
