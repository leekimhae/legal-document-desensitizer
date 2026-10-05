// Freeze genuine previous-candidate bytes for QA unit tests. This fixture is
// never an input to the current-product acceptance gate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { verifyArchiveIdentity } from '../../tools/portable/archive-identity.mjs';
const repo = resolve('.');
const base = 'artifacts/WB-04b/historical/metadata-before-case-lock-fix';
const cache = 'releases/.wb04b-history/metadata-before-case-lock-fix';
const archiveSources = 'artifacts/WB-04b/bound-source-bytes-661ae75d';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const safe = name => { assert.equal(isAbsolute(name), false); assert.ok(!name.includes('\0'));
  const path = resolve(repo, name.replaceAll('\\', '/')); assert.ok(!relative(repo, path).startsWith('..')); return path; };
const windowRaw = await readFile('artifacts/WB-04b/sensitive-window-current.json');
const window = JSON.parse(windowRaw); assert.ok(window.metadataAlignment);
const packagedRaw = await readFile('artifacts/WB-04/packaged-release-ui.json');
const packaged = JSON.parse(packagedRaw); assert.equal(packaged.status, 'passed');
const deliveryRaw = await readFile('artifacts/T09.5/release-acceptance.json');
const delivery = JSON.parse(deliveryRaw); assert.equal(delivery.status, 'passed');
const requirements = new Map();
const add = (name, digest, normalized = false) => {
  safe(name); assert.match(digest, /^[a-f0-9]{64}$/);
  const list = requirements.get(name) ?? []; list.push({ digest, normalized }); requirements.set(name, list);
};
for (const [name, digest] of Object.entries({ ...window.sourceHashes, ...window.checkerRepair.sources }))
  if (!['contracts/release/portable-delivery-v1.json', 'tools/acceptance/release-sign-recovery-window-report.mjs'].includes(name)) add(name, digest);
for (const [name, digest] of Object.entries(window.metadataAlignment.sources)) add(name, digest);
for (const [name, digest] of Object.entries(packaged.sourceHashes)) add(name, digest, true);
for (const [name, binding] of Object.entries(packaged.packageBindings)) add(name, binding.current);
for (const [name, digest] of Object.entries(packaged.checkerRepair.verificationSources)) add(name, digest);
for (const [name, digest] of Object.entries(delivery.sourceSha256)) add(name, digest, true);
add('contracts/release/portable-delivery-v1.json', window.metadataAlignment.currentPinSha256);
add('artifacts/WB-04/packaged-release-ui.json', sha(packagedRaw));
add('artifacts/T09.5/release-acceptance.json', sha(deliveryRaw));
for (const phase of packaged.phases) {
  const name = `artifacts/WB-04/packaged-release-ui-${phase.name}-${packaged.runId}.json`;
  add(name, sha(await readFile(safe(name))));
}
for (const [name, digest] of [[packaged.checkerRepair.originalReportPath, packaged.checkerRepair.originalReportSha256],
  [packaged.checkerRepair.archivedCheckerPath, packaged.checkerRepair.archivedCheckerSha256],
  ...['preclosing', 'closing'].map(phase => [packaged.checkerRepair[phase].outputPath, packaged.checkerRepair[phase].outputSha256])]) add(name, digest);
await mkdir(safe(base), { recursive: true }); await mkdir(safe(cache), { recursive: true });
const files = {};
for (const [name, checks] of requirements) {
  let found;
  for (const candidate of [join(archiveSources, name).replaceAll('\\', '/'), name]) {
    try {
      const bytes = await readFile(safe(candidate));
      const matches = checks.every(check => sha(check.normalized && /\.(?:ts|js|mjs|py|cs|json|html|css)$/iu.test(name)
        ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes) === check.digest);
      if (matches) { found = { bytes, candidate }; break; }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  assert.ok(found, `No byte-bound historical source for ${name}`);
  const target = `${base}/files/${name}`;
  await mkdir(dirname(safe(target)), { recursive: true });
  await writeFile(safe(target), found.bytes);
  files[name] = { path: target, sha256: sha(found.bytes) };
}
const zipName = 'releases/portable/legal-redactor-portable-full-0.1.0.zip';
const copyName = `${cache}/full-${packaged.archive.sha256}.zip`;
await verifyArchiveIdentity(packaged.archive, safe(zipName));
assert.equal((await lstat(safe(zipName))).isSymbolicLink(), false);
await copyFile(safe(zipName), safe(copyName));
await verifyArchiveIdentity({ ...packaged.archive, path: safe(copyName) }, safe(copyName));
files[zipName] = { path: copyName, sha256: packaged.archive.sha256, archive: true };
const windowPath = `${base}/window.json`, packagedPath = `${base}/packaged.json`;
await writeFile(safe(windowPath), windowRaw); await writeFile(safe(packagedPath), packagedRaw);
const descriptor = { version: 1, historicalUnitFixtureOnly: true, formalPass: false,
  sourceRunId: window.runId, packageRunId: packaged.runId,
  windowPath, windowSha256: sha(windowRaw), packagedPath, packagedSha256: sha(packagedRaw), files };
await writeFile(safe(`${base}/fixture.json`), JSON.stringify(descriptor, null, 2) + '\n');
console.log(JSON.stringify({ historicalUnitFixtureOnly: true, formalPass: false,
  files: Object.keys(files).length, archiveSha256: packaged.archive.sha256, descriptor: `${base}/fixture.json` }));
