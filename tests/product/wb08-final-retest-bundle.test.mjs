import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { measureBuffer } from '../../tools/portable/zip-write.mjs';

const moduleUrl = new URL('../../tools/wb08/build-final-retest-bundle.mjs', import.meta.url);

test('auxiliary kits reject drift, omissions, extra members and escaping pins before streaming', async () => {
  const { validateAuxiliaryKit } = await import(moduleUrl);
  const root = mkdtempSync(join(tmpdir(), 'wb08-final-helpers-'));
  const data = Buffer.from('fixed diagnostic helper');
  writeFileSync(join(root, 'helper.js'), data);
  const pins = [{ path: 'helper.js', ...measureBuffer(data, 'store') }];
  assert.equal(validateAuxiliaryKit({ root, pins }).length, 1);
  assert.throws(() => validateAuxiliaryKit({ root, pins: [] }), /PINS_REQUIRED/);
  assert.throws(() => validateAuxiliaryKit({ root, pins: [{ ...pins[0], path: '../helper.js' }] }), /PATH_PART/);
  assert.throws(() => validateAuxiliaryKit({ root, pins: [{ ...pins[0], path: 'missing.js' }] }), /MISSING_MEMBER/);
  writeFileSync(join(root, 'helper.js'), 'changed');
  assert.throws(() => validateAuxiliaryKit({ root, pins }), /AUXILIARY_BYTES/);
  writeFileSync(join(root, 'helper.js'), data);
  writeFileSync(join(root, 'unexpected.js'), 'extra');
  assert.throws(() => validateAuxiliaryKit({ root, pins }), /CLOSED_MEMBERS/);
});

function softwareFixture() {
  const root = mkdtempSync(join(tmpdir(), 'wb08-final-records-'));
  const listed = [
    { path: 'out/main/index.js', role: 'app', ...measureBuffer(Buffer.from('main'), 'store') },
    { path: '.runtime/python/python.exe', role: 'runtime', ...measureBuffer(Buffer.from('python'), 'store') },
  ];
  const manifest = { schemaVersion: 1, selfDigestExcluded: '便携清单.json', declaredEntries: 3,
    declaredBytes: 0, entries: listed.map(({ path, role, bytes, sha256 }) => ({ path, role, bytes, sha256 })) };
  for (let i = 0; i < 8; i++) manifest.declaredBytes = listed.reduce((sum, row) => sum + row.bytes, 0) + Buffer.byteLength(JSON.stringify(manifest));
  const raw = Buffer.from(JSON.stringify(manifest));
  writeFileSync(join(root, '便携清单.json'), raw);
  const self = { path: '便携清单.json', role: 'generated', ...measureBuffer(raw, 'store') };
  return { software: [...listed, self], preparation: { softwareRoot: root, softwareFiles: 3,
    softwareBytes: manifest.declaredBytes, softwareManifestSha256: self.sha256 } };
}

test('resumed write refuses omitted software before creating any archive', async () => {
  const { writePreparedBundle } = await import(moduleUrl);
  const { preparation } = softwareFixture();
  const output = join(preparation.softwareRoot, 'refused.zip');
  await assert.rejects(() => writePreparedBundle({ preparation, software: [], output,
    evidenceRoot: preparation.softwareRoot }), /SOFTWARE_RECORD_COUNT/);
  assert.equal(existsSync(output), false);
  assert.equal(existsSync(output + '.partial'), false);
});

test('prepared software binds totals, manifest bytes and its exact path, role and digest set', async () => {
  const api = await import(moduleUrl);
  assert.equal(typeof api.validatePreparedSoftware, 'function');
  const fixture = softwareFixture();
  assert.doesNotThrow(() => api.validatePreparedSoftware(fixture));
  const changed = (index, patch) => fixture.software.map((row, i) => i === index ? { ...row, ...patch } : row);
  assert.throws(() => api.validatePreparedSoftware({ ...fixture, software: fixture.software.slice(1) }), /SOFTWARE_RECORD_COUNT/);
  assert.throws(() => api.validatePreparedSoftware({ ...fixture, software: changed(0, { bytes: 100 }) }), /SOFTWARE_RECORD_BYTES/);
  assert.throws(() => api.validatePreparedSoftware({ ...fixture, software: changed(0, { path: 'out/main/wrong.js' }) }), /SOFTWARE_MANIFEST_ENTRY/);
  assert.throws(() => api.validatePreparedSoftware({ ...fixture, software: changed(0, { role: 'runtime' }) }), /SOFTWARE_MANIFEST_ENTRY/);
  assert.throws(() => api.validatePreparedSoftware({ ...fixture, software: changed(0, { sha256: '0'.repeat(64) }) }), /SOFTWARE_MANIFEST_ENTRY/);
  assert.throws(() => api.validatePreparedSoftware({ ...fixture, software: changed(0, { path: fixture.software[1].path }) }), /BUNDLE_DUPLICATE_PATH/);
  assert.throws(() => api.validatePreparedSoftware({ ...fixture,
    preparation: { ...fixture.preparation, softwareManifestSha256: '0'.repeat(64) } }), /SOFTWARE_MANIFEST_PIN/);
  writeFileSync(join(fixture.preparation.softwareRoot, '便携清单.json'), 'tampered');
  assert.throws(() => api.validatePreparedSoftware(fixture), /SOFTWARE_MANIFEST_PIN/);
});

test('material files retain the declared content and positive or negative role', async () => {
  const api = await import(moduleUrl);
  assert.equal(typeof api.validateBundleMaterials, 'function');
  const materialsRoot = mkdtempSync(join(tmpdir(), 'wb08-final-material-pins-'));
  mkdirSync(join(materialsRoot, 'materials/positive'), { recursive: true });
  const raw = Buffer.from('EXPECTED');
  const row = { path: 'materials/positive/a.txt', role: 'positive', ...measureBuffer(raw, 'store') };
  const materials = { entries: [row] };
  writeFileSync(join(materialsRoot, row.path), raw);
  assert.doesNotThrow(() => api.validateBundleMaterials({ materialsRoot, materials }));
  assert.throws(() => api.validateBundleMaterials({ materialsRoot, materials: { entries: [{ ...row, role: 'negative' }] } }), /MATERIAL_ROLE/);
  assert.throws(() => api.validateBundleMaterials({ materialsRoot, materials: { entries: [{ ...row, path: '../outside.txt' }] } }), /BUNDLE_PATH_PART/);
  writeFileSync(join(materialsRoot, row.path), 'ACTUAL_DRIFT');
  assert.throws(() => api.validateBundleMaterials({ materialsRoot, materials }), /MATERIAL_BYTES/);
  writeFileSync(join(materialsRoot, row.path), 'UNWANTED');
  assert.throws(() => api.validateBundleMaterials({ materialsRoot, materials }), /MATERIAL_SHA/);
});

test('network inclusion requires the six pinned files and all seven matching software executables', async () => {
  const api = await import(moduleUrl);
  assert.equal(typeof api.validateBundleNetwork, 'function');
  const trusted = fileURLToPath(new URL('../../artifacts/WB-08/final-closeout-20261112/network-kit/files/', import.meta.url));
  const networkRoot = mkdtempSync(join(tmpdir(), 'wb08-final-network-pins-'));
  for (const file of readdirSync(trusted)) copyFileSync(join(trusted, file), join(networkRoot, file));
  const plan = JSON.parse(readFileSync(join(networkRoot, 'seven-programs.json')));
  const software = plan.programs.map(({ relativePath, bytes, sha256 }) => ({ path: relativePath, bytes, sha256 }));
  assert.doesNotThrow(() => api.validateBundleNetwork({ networkRoot, software }));
  assert.throws(() => api.validateBundleNetwork({ networkRoot, software: software.slice(1) }), /NETWORK_SOFTWARE_PROGRAM/);
  assert.throws(() => api.validateBundleNetwork({ networkRoot,
    software: software.map((row, i) => i === 0 ? { ...row, sha256: '0'.repeat(64) } : row) }), /NETWORK_SOFTWARE_PROGRAM/);
  writeFileSync(join(networkRoot, 'set-target-app-network.ps1'), 'not the reviewed script');
  assert.throws(() => api.validateBundleNetwork({ networkRoot, software }), /NETWORK_MEMBER_BYTES|NETWORK_MEMBER_SHA/);
  copyFileSync(join(trusted, 'set-target-app-network.ps1'), join(networkRoot, 'set-target-app-network.ps1'));
  const manifest = JSON.parse(readFileSync(join(networkRoot, 'kit-manifest.json')));
  manifest.task = 'self-signed-other-task';
  writeFileSync(join(networkRoot, 'kit-manifest.json'), JSON.stringify(manifest));
  assert.throws(() => api.validateBundleNetwork({ networkRoot, software }), /NETWORK_KIT_PIN/);
  copyFileSync(join(trusted, 'kit-manifest.json'), join(networkRoot, 'kit-manifest.json'));
  writeFileSync(join(networkRoot, '99-unexpected.cmd'), 'unexpected');
  assert.throws(() => api.validateBundleNetwork({ networkRoot, software }), /NETWORK_CLOSED_FILE_SET/);
});

test('final bundle validates Windows extraction paths before writing', async () => {
  assert.ok(existsSync(fileURLToPath(moduleUrl)), 'missing final retest bundle builder');
  const { assertBundleNames } = await import(moduleUrl);
  assert.doesNotThrow(() => assertBundleNames(['WB08终测-20261112/软件/app.txt']));
  assert.throws(() => assertBundleNames(['x/../outside.txt']));
  assert.throws(() => assertBundleNames(['X/a', 'x/A']));
  assert.throws(() => assertBundleNames(['x/' + 'a'.repeat(256)]));
  assert.throws(() => assertBundleNames(['x/nul\u0000name']));
});

test('packaging source projection keeps source-only Electron and launcher inputs outside the software tree', async () => {
  const { packagingProjection } = await import(moduleUrl);
  const root = mkdtempSync(join(tmpdir(), 'wb08-final-projection-'));
  const softwareRoot = join(root, 'software'), sourceRoot = join(root, 'source');
  for (const dir of ['out', 'references', 'node_modules/zod']) mkdirSync(join(softwareRoot, dir), { recursive: true });
  for (const dir of ['node_modules/electron/dist', 'tools/portable']) mkdirSync(join(sourceRoot, dir), { recursive: true });
  writeFileSync(join(sourceRoot, 'node_modules/electron/dist/version'), '44.1.1');
  writeFileSync(join(sourceRoot, 'tools/portable/portable-start.mjs'), 'launcher');
  writeFileSync(join(sourceRoot, 'package.json'), '{"version":"0.1.0"}');
  const projection = packagingProjection({ projection: join(root, 'projection'), softwareRoot, sourceRoot, dependencies: ['zod'] });
  assert.equal(readFileSync(join(projection, 'node_modules/electron/dist/version'), 'utf8'), '44.1.1');
  assert.equal(existsSync(join(softwareRoot, 'node_modules/electron')), false);
  assert.equal(existsSync(join(softwareRoot, 'tools/portable')), false);
  assert.throws(() => packagingProjection({ projection, softwareRoot, sourceRoot, dependencies: [] }), /EXISTS/);
});

test('software selection drops stale renderer and generated metadata while preserving fixed runtime sources', async () => {
  assert.ok(existsSync(fileURLToPath(moduleUrl)));
  const { selectSoftwareFiles } = await import(moduleUrl);
  const root = mkdtempSync(join(tmpdir(), 'wb08-final-selection-'));
  const renderer = join(root, 'renderer'); mkdirSync(renderer);
  writeFileSync(join(renderer, 'index.html'), '<html>new</html>');
  writeFileSync(join(renderer, 'index.css'), '.fixed{}');
  const manifest = { entries: [{ path: 'out/renderer/old.js', role: 'app' },
    { path: '.runtime/python/python.exe', role: 'runtime' }, { path: '便携清单.json', role: 'generated' }] };
  const rows = selectSoftwareFiles({ manifest, baselineRoot: root, rendererRoot: renderer,
    generatedPaths: ['便携清单.json'] });
  assert.deepEqual(rows.map(row => row.path).sort(), ['.runtime/python/python.exe', 'out/renderer/index.css', 'out/renderer/index.html']);
  assert.equal(rows.find(row => row.role === 'runtime').source, join(root, '.runtime/python/python.exe'));
});

test('generated files must reproduce the measured bytes and cannot silently lose their data', async () => {
  assert.ok(existsSync(fileURLToPath(moduleUrl)));
  const { hydrateGenerated } = await import(moduleUrl);
  const p = { README_NAME: '使用说明.txt', MANIFEST_NAME: '便携清单.json', factBag: x => x };
  const builder = { instructionsText: () => 'readme', manifestText: () => 'manifest' };
  const generated = [{ path: 'start.cmd', data: Buffer.from('start') }];
  const entries = [['start.cmd', 'start'], ['使用说明.txt', 'readme'], ['便携清单.json', 'manifest']]
    .map(([path, text]) => ({ path, name: 'app/' + path, role: 'generated', generated: true, ...measureBuffer(Buffer.from(text), 'store') }));
  const composed = { entries, profile: { id: 'full' }, app: { version: '0.1.0' },
    runtimes: { electron: '44.1.1', python: '3.12.10' }, totals: { entries: 3, unpackedBytes: 19 }, roles: {} };
  const actual = hydrateGenerated({ composed, selected: [], captured: generated, builder, policy: p });
  assert.equal(actual.length, 3);
  assert.equal(actual.find(row => row.path === '便携清单.json').data.toString(), 'manifest');
  assert.throws(() => hydrateGenerated({ composed, selected: [], captured: generated,
    builder: { ...builder, manifestText: () => 'wrong' }, policy: p }), /GENERATED_BYTES/);
});
