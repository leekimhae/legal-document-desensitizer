import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const testsRoot = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.join(testsRoot, `owned-inventory-${randomUUID()}`);
fs.mkdirSync(fixtureRoot);
const contained = (target, boundary) => {
  const relative = path.relative(boundary, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};
let result;
try {
  result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(testsRoot, 'fixtures.ps1'), '-Collector', path.join(testsRoot, '..', 'collect.ps1'),
    '-FixtureRoot', fixtureRoot], { encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, `DefinitionsOnly fixture harness must exit 0: ${result.stderr}`);
  assert.equal(result.stderr, '', 'No raw errors should be emitted by fixture helpers');
  assert.ok(!result.stdout.includes('Phase:'), 'Collector main must never run');
  const value = JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
  const fixtureDigest = createHash('sha256').update(fs.readFileSync(path.join(fixtureRoot, 'c10.dll'))).digest('hex');
  const oversizedReportExists = fs.existsSync(path.join(fixtureRoot, 'WB08-system-dependency-inventory-22222222222222222222222222222222.json'));

  test('PE parser uses bounded synthetic headers and rejects malformed data', () => {
    assert.deepEqual(value.pe, { machine: 'AMD64', machineCode: '0x8664', peKind: 'PE32+', linkerVersion: '14.42' });
    assert.deepEqual(value.invalidRejected, [true, true, true]);
  });
  test('File rows preserve bounded states, hashes, reparse rejection, and hardlink support', () => {
    assert.equal(value.present.state, 'present');
    assert.equal(value.present.bytes, 512);
    assert.equal(value.present.sha256, fixtureDigest);
    assert.deepEqual(value.present.pe, value.pe);
    for (const [key, state] of Object.entries({ large: 'too-large', missing: 'missing', directory: 'not-file',
      invalidFile: 'invalid-pe', unavailable: 'read-unavailable', reparse: 'path-reparse', hardlink: 'present' })) {
      assert.equal(value[key].state, state, key);
      assert.deepEqual(Object.keys(value[key]).sort(), ['location', 'leaf', 'state', 'bytes', 'sha256', 'fileVersion', 'pe'].sort());
      assert.ok(!JSON.stringify(value[key]).includes(fixtureRoot), 'Rows must omit raw source paths');
    }
    assert.equal(value.large.sha256, null);
    assert.equal(value.hardlink.sha256, value.present.sha256);
  });
  test('Inventory scope contains exactly the 18 fixed paths under fake roots', () => {
    const expected = [];
    for (const leaf of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'ucrtbase.dll',
      'kernel32.dll', 'kernelbase.dll', 'advapi32.dll', 'dbghelp.dll']) {
      expected.push({ location: 'system32', leaf, path: path.join(fixtureRoot, 'fake-windows', 'System32', leaf) });
    }
    for (const [location, relative] of [['portable-python', '.runtime/python'], ['mineru-python', '.runtime/mineru-3.4.5-cpu/python'],
      ['torch-lib', '.runtime/mineru-3.4.5-cpu/packages/torch/lib']]) {
      for (const leaf of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']) {
        expected.push({ location, leaf, path: path.join(fixtureRoot, 'fake-install', relative, leaf) });
      }
    }
    expected.push({ location: 'torch-lib', leaf: 'c10.dll', path: path.join(fixtureRoot, 'fake-install', '.runtime/mineru-3.4.5-cpu/packages/torch/lib/c10.dll') });
    assert.equal(value.rows.length, 18);
    assert.deepEqual(value.rows.map(row => ({ ...row, path: path.normalize(row.path) })), expected);
  });
  test('Registry readers receive exact whitelists and expose no raw exceptions or extra values', () => {
    const osFields = ['CurrentMajorVersionNumber', 'CurrentMinorVersionNumber', 'CurrentBuildNumber', 'UBR', 'DisplayVersion', 'ReleaseId'];
    const vcFields = ['Installed', 'Version', 'Major', 'Minor', 'Bld', 'Rbld'];
    assert.deepEqual(value.registryCalls, [
      { subkey: 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', fields: osFields },
      { subkey: 'SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x64', fields: vcFields }]);
    assert.equal(value.os.state, 'present'); assert.equal(value.vc.state, 'present');
    assert.deepEqual(Object.keys(value.os.values), osFields); assert.deepEqual(Object.keys(value.vc.values), vcFields);
    assert.equal(value.os.values.CurrentBuildNumber, '18362'); assert.equal(value.vc.values.Installed, 1);
    assert.deepEqual(value.registryFailed, { state: 'read-unavailable', values: {} });
    assert.deepEqual(value.registryMissing, { state: 'missing', values: {} });
    assert.ok(Object.values(value.registryBadValues.values).every(item => item === null));
    assert.equal(value.registryLongVersion.values.Version, null, 'Version strings longer than 64 characters are rejected');
    for (const row of [value.os, value.vc, value.registryFailed, value.registryBadValues]) assert.ok(!JSON.stringify(row).includes('PRIVATE'));
  });
  test('Known c10 imports appear only for the exact identity, including empty delay-import arrays', () => {
    assert.equal(value.matched.identityMatched, true); assert.equal(value.matched.importsFromContract, true);
    assert.deepEqual(value.matched.directImports, ['KERNEL32.dll', 'VCRUNTIME140.dll']);
    assert.deepEqual(value.matched.delayImports, []);
    for (const row of [value.mismatched, value.notPresent]) {
      assert.equal(row.identityMatched, false); assert.equal(row.importsFromContract, false);
      assert.deepEqual(row.directImports, []); assert.deepEqual(row.delayImports, []);
      assert.ok(!JSON.stringify(row).includes('PRIVATE'));
    }
  });
  test('Reports use fixed fresh leaves and reject overwrite, escape, reparse, and oversized values', () => {
    assert.equal(value.reportLeaf, 'WB08-system-dependency-inventory-0123456789abcdef0123456789abcdef.json');
    assert.deepEqual(value.report, { schemaVersion: 1, scope: 'fixture' });
    for (const key of ['overwriteRejected', 'scopeRejected', 'reportReparseRejected', 'boundRejected']) assert.equal(value[key], true, key);
    assert.equal(oversizedReportExists, false);
  });
  test('Output scope rejects installation and Windows paths before writing, without prefix false positives', () => {
    assert.deepEqual(value.outputScopeRejected, [true, true, true, true, true, true]);
    assert.equal(value.outputSimilarPrefixesAllowed, true);
    const source = fs.readFileSync(path.join(testsRoot, '..', 'collect.ps1'), 'utf8');
    assert.match(source, /function Write-InventoryReport\([^\n]*\)\{\r?\n\s*Assert-InventoryOutputScope /);
  });
} finally {
  // Remove only this test's verified local junction and owned fixture directory.
  const resolved = fs.realpathSync(fixtureRoot);
  assert.ok(contained(resolved, fs.realpathSync(testsRoot)) && !fs.lstatSync(fixtureRoot).isSymbolicLink());
  const junction = path.join(fixtureRoot, 'junction');
  if (fs.existsSync(junction)) {
    assert.ok(fs.lstatSync(junction).isSymbolicLink() && contained(fs.realpathSync(junction), resolved));
    fs.rmdirSync(junction);
  }
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}
