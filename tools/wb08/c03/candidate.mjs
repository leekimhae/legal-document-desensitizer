import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const productCommit = '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32';
export const zipSha256 = '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30';
export const manifestSha256 = '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03';
export const bindingFile = new URL('../../../artifacts/WB-08/paddle-20261122-09/candidate.json', import.meta.url);
export const networkPrograms = [
  'runtime/electron/electron.exe', '.runtime/python/python.exe', '.runtime/paddleocr-cpu/python/python.exe',
  'out/native/MineruHost.exe', 'out/native/SidecarHost.exe', 'out/native/PathBroker.exe', 'out/native/SecretPrompt.exe',
];

export async function hashFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function verifyCandidate(archive, install) {
  const binding = JSON.parse(await readFile(bindingFile, 'utf8'));
  assert.deepEqual([binding.productCommit, binding.sha256, binding.payloadManifestSha256],
    [productCommit, zipSha256, manifestSha256]);
  assert.equal((await stat(archive)).size, binding.bytes, 'Candidate ZIP length');
  assert.equal(await hashFile(archive), zipSha256, 'Candidate ZIP SHA-256');
  const manifestFile = join(install, '便携清单.json');
  assert.equal(await hashFile(manifestFile), manifestSha256, 'Portable manifest SHA-256');
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  const files = new Map(manifest.entries.map(entry => [entry.path, entry]));
  assert.equal(files.size, manifest.entries.length, 'Duplicate portable path');
  assert.equal(binding.pins.length, 15);
  assert.equal(new Set(binding.pins.map(pin => pin.path)).size, 15);
  const programs = networkPrograms.map(path => {
    assert.ok(files.has(path), `Missing network program ${path}`);
    const { bytes, sha256 } = files.get(path);
    return { path, bytes, sha256 };
  });
  for (const { path, bytes, sha256 } of [...binding.pins, ...programs]) {
    assert.equal(files.get(path)?.sha256, sha256, `Portable entry ${path}`);
    assert.equal(files.get(path)?.bytes, bytes, `Portable length ${path}`);
    const file = join(install, path);
    assert.equal((await stat(file)).size, bytes, `Installed length ${path}`);
    assert.equal(await hashFile(file), sha256, `Installed hash ${path}`);
  }
  return { productCommit, zipSha256, zipBytes: binding.bytes, manifestSha256, install,
    pins: binding.pins, networkPrograms: programs };
}
