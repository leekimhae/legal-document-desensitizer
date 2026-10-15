import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '../../..');
export const BASELINE = resolve(HERE, 'baseline');
export const STAGE = resolve(HERE, 'build-staging');
export const BUNDLE = resolve(HERE, 'repair-bundle');
export const PAYLOAD = resolve(BUNDLE, 'payload');
export const BASE_ZIP_HASH = '70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9';
export const BASE_MANIFEST_HASH = 'ef949f8daeed87a84c908c864a923f3fa51d9f6c02e112e4bd77bc86cf97a795';
export const PURPOSE = 'WB08MixedRegionRepair';
export const SCOPE = 'nine-files-after-quiet-e51-and-parsed-source-8928';
export const PYTHON_PATHS = ['python-core/desensitizer_core/sidecar_worker.py',
  'python-core/desensitizer_core/sensitive/regions.py'];
// Python and its two integrity tables move before Main. The manifest commits last.
export const PATHS = [...PYTHON_PATHS, 'out/native/SidecarHost.exe', 'out/native/MineruHost.exe',
  'out/main/index.js', 'out/main/chunks/acceptance-material-DlOrjlWm.js',
  'out/main/chunks/acceptance-ocr-BlMgRvh2.js', 'out/main/chunks/window-Bsmbn-rA.js', '便携清单.json'];
export const BUILD_PATHS = ['desktop/native/SidecarHost.cs', 'tools/windows/build-sidecar-host.mjs',
  'tools/windows/build-mineru-host.mjs', 'tools/windows/pin-pe-volatile.mjs'];
export const hash = raw => createHash('sha256').update(raw).digest('hex');
export const fingerprint = raw => ({ bytes: raw.length, sha256: hash(raw) });
export const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
export function owned(path) {
  const absolute = resolve(path);
  assert.ok(absolute.startsWith(HERE + sep), 'asset output must stay in this new sibling directory');
  for (let parent = absolute; parent !== dirname(parent); parent = dirname(parent))
    if (existsSync(parent)) assert.equal(lstatSync(parent).isSymbolicLink(), false, 'reparse output ancestor');
  return absolute;
}
export function writeNewOrEqual(path, raw) {
  owned(path); mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) assert.deepEqual(readFileSync(path), raw, `existing asset differs: ${path}`);
  else writeFileSync(path, raw, { flag: 'wx' });
}
export function baselineManifest() {
  const raw = readFileSync(resolve(BASELINE, '便携清单.json'));
  assert.equal(hash(raw), BASE_MANIFEST_HASH);
  return { raw, manifest: JSON.parse(raw) };
}
