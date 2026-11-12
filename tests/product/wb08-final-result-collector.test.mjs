import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const builder = new URL('../../tools/wb08/build-final-result-collector.mjs', import.meta.url);
const quote = text => "'" + text.replaceAll("'", "''") + "'";
const sha = data => createHash('sha256').update(data).digest('hex');
const runId = 'run-20261112T010203Z-11111111-1111-4111-8111-111111111111';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

async function fixture(t, action) {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-collector-fixture-'));
  t.after(() => { assert.equal(dirname(resolve(folder)), resolve(tmpdir())); rmSync(folder, { recursive: true, force: true }); });
  const api = await import(builder);
  const kit = api.buildFinalResultCollector({ outputDirectory: join(folder, 'kit') });
  const bundle = join(folder, 'bundle'); const workspaces = join(folder, 'workspaces');
  const positive = join(folder, 'outputs', '正例'); const negative = join(folder, 'outputs', '负例');
  mkdirSync(bundle); mkdirSync(workspaces); mkdirSync(positive, { recursive: true });
  const root = join(workspaces, id); const config = join(root, '00_任务配置');
  mkdirSync(join(config, 'versions'), { recursive: true });
  const manifest = { schemaVersion: 2, dataVersion: 2, layoutVersion: 2, workspaceId: id, revision: 1,
    caseLabel: 'WB08-FINAL-20261112-原T', appVersion: '0.1.0', createdAt: '2026-11-12T01:02:03.000Z',
    updatedAt: '2026-11-12T01:02:03.000Z', publishRoot: join(positive, '02_Agent脱敏材料'),
    storage: { protocol: 'wb05-activation-v2',
      case: { rootIdentity: '12345678:1234567812345678', epochId: '11111111-1111-4111-8111-111111111111', formatSha256: '1'.repeat(64), appendLedgerIdentity: '12345678:1234567812345679' },
      publication: { rootIdentity: '12345678:1234567812345680', epochId: '22222222-2222-4222-8222-222222222222', formatSha256: '2'.repeat(64), parentIdentity: '12345678:1234567812345681' } } };
  function saveManifest() {
    const raw = Buffer.from(JSON.stringify(manifest) + '\n');
    writeFileSync(join(config, 'versions', '00000001.json'), raw);
    writeFileSync(join(config, 'current.json'), JSON.stringify({ schemaVersion: 1, workspaceId: id, revision: 1, manifestSha256: sha(raw) }));
  }
  saveManifest();
  writeFileSync(join(root, 'synthetic.txt'), 'SYNTHETIC ONLY\n');
  mkdirSync(join(root, '03_实体与映射/空目录'), { recursive: true });
  writeFileSync(join(positive, 'recovered-mapping.json'), '{"synthetic":true}\n');
  for (const path of ['工具/应用禁网/state', '工具/应用禁网/results', '工具/授权负例/reports']) {
    mkdirSync(join(bundle, path), { recursive: true }); writeFileSync(join(bundle, path, 'synthetic.json'), '{}\n');
  }
  const context = { Bundle: bundle, Workspaces: workspaces, Positive: positive, Negative: negative };
  await action({ api, folder, kit, bundle, workspaces, positive, negative, root, config, context, manifest, saveManifest });
}

function ps(engine, fixture, body) {
  const script = join(fixture.folder, 'fixture.ps1');
  writeFileSync(script, '\uFEFF. ' + quote(join(fixture.kit.filesDirectory, 'collect-final-results.ps1')) + '\n' +
    '$ctx = ' + '@{ ' + Object.entries(fixture.context).map(([key, value]) => key + '=' + quote(value)).join('; ') + ' }\n' + body, 'utf8');
  const result = spawnSync(engine, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8', timeout: 60000 });
  assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
  return result.stdout;
}

test('result collector builder exists', () => assert.ok(existsSync(fileURLToPath(builder)), 'RESULT_COLLECTOR_BUILDER_MISSING'));

test('kit contains four pinned members and a literal CMD entry point', async t => fixture(t, ({ kit }) => {
  assert.deepEqual(readdirSync(kit.filesDirectory).sort(), ['01-收集本轮结果.cmd', 'collect-final-results.ps1', 'kit-manifest.json', '使用说明.txt'].sort());
  const manifest = JSON.parse(readFileSync(join(kit.filesDirectory, 'kit-manifest.json')));
  for (const file of manifest.members) {
    const raw = readFileSync(join(kit.filesDirectory, file.path));
    assert.equal(file.bytes, raw.length); assert.equal(file.sha256, sha(raw));
  }
  const core = readFileSync(join(kit.filesDirectory, 'collect-final-results.ps1'), 'utf8');
  assert.doesNotMatch(core, /Compress-Archive|Get-CimInstance|Get-WmiObject|Stop-Process|Remove-Item|Read-Host/);
  assert.match(core, /ZipArchive/); assert.match(core, /WB08-FINAL-20261112-原T/);
  assert.match(core, /WB08-FINAL-20261112-损坏负例/);
}));

for (const engine of ['powershell.exe', 'pwsh.exe']) {
  test(engine + ': collects exact synthetic case, fixed outputs and receipts; ZIP hashes and source immutability', async t => fixture(t, f => {
    const output = ps(engine, f, `
$result = Invoke-WB08FinalCollection -Context $ctx -RunId '${runId}'
if ($result.status -ne 'COLLECTED') { throw ('COLLECTION_FAILED: ' + ($result | ConvertTo-Json -Depth 20 -Compress)) }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($result.zip.path)
try {
  if ($zip.Entries.Count -ne ($result.counts.files + $result.counts.directories)) { throw 'ZIP_COUNT' }
  foreach ($directory in $result.directories) { if ($null -eq $zip.GetEntry($directory.archivePath)) { throw 'EMPTY_DIRECTORY_MISSING' } }
  foreach ($row in $result.files) {
    $entry = $zip.GetEntry($row.archivePath)
    if ($null -eq $entry) { throw 'ZIP_ENTRY_MISSING' }
    $s = $entry.Open(); try { $hash = Get-WB08Digest $s } finally { $s.Dispose() }
    if ($hash -ne $row.sha256 -or $entry.Length -ne $row.bytes) { throw 'ZIP_BYTES' }
  }
} finally { $zip.Dispose() }
$result | ConvertTo-Json -Depth 20 -Compress
`);
    const report = JSON.parse(output.trim());
    assert.equal(report.status, 'COLLECTED'); assert.equal(report.productExecuted, false);
    assert.equal(report.processCleanup.status, 'NOT_MEASURED');
    assert.ok(report.missing.some(row => row.sourceId === 'workspace:negative'));
    assert.ok(report.files.some(row => row.archivePath.endsWith('recovered-mapping.json')));
    assert.equal(report.sources.find(row => row.sourceId === 'workspace:' + id).caseCode, 'WB08-FINAL-20261112-原T');
    assert.equal(sha(readFileSync(report.zip.path)), report.zip.sha256);
    assert.equal(readFileSync(join(f.root, 'synthetic.txt'), 'utf8'), 'SYNTHETIC ONLY\n');
    assert.equal(readFileSync(join(f.positive, 'recovered-mapping.json'), 'utf8'), '{"synthetic":true}\n');
    assert.equal(report.counts.files, 7); assert.equal(report.functionalAcceptance, false);
    assert.equal(report.counts.directories, 1);
  }));

  for (const scenario of ['unknown-case', 'pointer-hash', 'wrong-publish-root', 'unknown-field', 'lock', 'writer-lease', 'collision', 'source-drift', 'junction', 'alias-overlap', 'physical-alias', 'pending-creation']) {
    test(engine + ': rejects ' + scenario + ' without modifying sources', async t => fixture(t, f => {
      let setup = '';
      if (scenario === 'unknown-case') { f.manifest.caseLabel = '真实旧案不可收'; f.saveManifest(); }
      if (scenario === 'pointer-hash') writeFileSync(join(f.config, 'current.json'), JSON.stringify({ schemaVersion: 1, workspaceId: id, revision: 1, manifestSha256: '0'.repeat(64) }));
      if (scenario === 'wrong-publish-root') { f.manifest.publishRoot = join(f.folder, 'other'); f.saveManifest(); }
      if (scenario === 'unknown-field') { f.manifest.caseCode = f.manifest.caseLabel; f.saveManifest(); }
      if (scenario === 'lock') writeFileSync(join(f.config, '.write-lock'), 'synthetic lock');
      if (scenario === 'collision') mkdirSync(join(f.bundle, '回传结果', runId), { recursive: true });
      if (scenario === 'pending-creation') mkdirSync(join(f.workspaces, '.v2-creation-' + id));
      // The override is installed after saving the original; source drift is a new-file race only inside this synthetic fixture.
      if (scenario === 'source-drift') setup = `$script:drifted = $false
Set-Item Function:Get-WB08InventoryOriginal (Get-Item Function:Get-WB08Inventory).ScriptBlock
function Get-WB08Inventory { param($Source) $a = @(Get-WB08InventoryOriginal $Source); if (-not $script:drifted) { $script:drifted=$true; [IO.File]::WriteAllText(${quote(join(f.root, 'unexpected.txt'))}, 'synthetic addition') }; return $a }`;
      if (scenario === 'junction') setup = `New-Item -ItemType Junction -Path ${quote(join(f.root, 'linked'))} -Target ${quote(f.positive)} | Out-Null`;
      if (scenario === 'alias-overlap') setup = '$ctx.Positive = $ctx.Workspaces';
      if (scenario === 'physical-alias') setup = `Set-Item Function:Get-WB08PhysicalPathIdentityOriginal (Get-Item Function:Get-WB08PhysicalPathIdentity).ScriptBlock
function Get-WB08PhysicalPathIdentity { param($Path) if ($Path -eq $ctx.Positive) { return Get-WB08PhysicalPathIdentityOriginal $ctx.Workspaces }; return Get-WB08PhysicalPathIdentityOriginal $Path }`;
      if (scenario === 'writer-lease') setup = `$lease = [IO.File]::Open(${quote(join(f.root, 'synthetic.txt'))}, [IO.FileMode]::Open, [IO.FileAccess]::Write, [IO.FileShare]::None)`;
      const expected = { 'unknown-case': 'UNAPPROVED_CASE_PRESENT_ARCHIVE_OLD_WORKSPACES_FIRST', 'pointer-hash': 'MANIFEST_HASH_MISMATCH',
        'wrong-publish-root': 'FIXED_PUBLICATION_ROOT_REQUIRED', 'unknown-field': 'MANIFEST_KEYS_INVALID', lock: 'WORKSPACE_WRITE_LOCK_PRESENT',
        'writer-lease': 'IO_SCHEMA_OR_LOCK_FAILURE', collision: 'RUN_OUTPUT_COLLISION', 'source-drift': 'SOURCE_INVENTORY_DRIFT',
        junction: 'IO_SCHEMA_OR_LOCK_FAILURE', 'alias-overlap': 'PHYSICAL_SOURCE_OUTPUT_OVERLAP', 'physical-alias': 'PHYSICAL_SOURCE_OUTPUT_OVERLAP',
        'pending-creation': 'WORKSPACE_V2_CREATION_PENDING' }[scenario];
      const before = readFileSync(join(f.root, 'synthetic.txt'));
      ps(engine, f, setup + `
$r = Invoke-WB08FinalCollection -Context $ctx -RunId '${runId}'
if ($r.status -ne 'REJECTED') { throw 'EXPECTED_REJECTION' }
if ($r.zip -ne $null) { throw 'NO_COMPLETED_ZIP_ON_REJECTION' }
if ($r.errorCode -ne '${expected}') { throw ('WRONG_REJECTION: ' + $r.errorCode) }
if (Get-Variable lease -ErrorAction SilentlyContinue) { $lease.Dispose() }
`);
      assert.deepEqual(readFileSync(join(f.root, 'synthetic.txt')), before);
    }));
  }

  test(engine + ': both exact case names and legacy-v1 manifest are supported; global caches are excluded', async t => fixture(t, f => {
    f.manifest.schemaVersion = f.manifest.dataVersion = f.manifest.layoutVersion = 1; delete f.manifest.storage; f.saveManifest();
    const negativeId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const negativeConfig = join(f.workspaces, negativeId, '00_任务配置');
    mkdirSync(join(negativeConfig, 'versions'), { recursive: true }); mkdirSync(f.negative, { recursive: true });
    const raw = Buffer.from(JSON.stringify({ ...f.manifest, workspaceId: negativeId, caseLabel: 'WB08-FINAL-20261112-损坏负例', publishRoot: join(f.negative, '02_Agent脱敏材料') }));
    writeFileSync(join(negativeConfig, 'versions/00000001.json'), raw);
    writeFileSync(join(negativeConfig, 'current.json'), JSON.stringify({ schemaVersion: 1, workspaceId: negativeId, revision: 1, manifestSha256: sha(raw) }));
    for (const name of ['.sidecar-runtime', '.mineru-runtime', '.mineru-diagnostics']) { mkdirSync(join(f.workspaces, name)); writeFileSync(join(f.workspaces, name, 'not-collected.bin'), 'synthetic cache'); }
    const output = ps(engine, f, `$r = Invoke-WB08FinalCollection -Context $ctx -RunId '${runId}'
if ($r.status -ne 'COLLECTED') { throw ('FAILED:' + $r.errorCode) }
$r | ConvertTo-Json -Depth 20 -Compress`);
    const report = JSON.parse(output.trim());
    assert.ok(report.sources.some(row => row.sourceId === 'workspace:' + negativeId));
    assert.ok(!report.files.some(row => /not-collected|\.sidecar|\.mineru/.test(row.archivePath)));
    assert.ok(!report.missing.some(row => row.sourceId === 'workspace:negative'));
    assert.deepEqual(report.excluded.map(row => row.name).sort(), ['.sidecar-runtime', '.mineru-runtime', '.mineru-diagnostics'].sort());
  }));

  test(engine + ': unsafe local path forms and invocation profile are rejected', async t => fixture(t, f => {
    ps(engine, f, `foreach ($path in @('C:\\temp\\..\\real', '\\\\server\\share', 'C:\\temp\\file:stream', 'C:\\temp\\trailing.')) {
  $rejected = $false; try { Assert-WB08Path $path } catch { $rejected = $true }; if (-not $rejected) { throw 'UNSAFE_PATH_ACCEPTED' }
}
$env:USERNAME = 'FixtureUser'; $env:USERPROFILE = 'C:\\Users\\FixtureUser'
$rejected = $false; try { Get-WB08FinalContext } catch { $rejected = $true }; if (-not $rejected) { throw 'NON_T_ACCEPTED' }`);
  }));
}
