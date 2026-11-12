import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync,
  readSync, realpathSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readCentralDirectory, readEntry } from '../portable/zip-read.mjs';

export const TRUSTED_R2 = Object.freeze({ entries: 30452, bytes: 7231783,
  sha256: '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b' });
const hash = raw => createHash('sha256').update(raw).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const lower = path => resolve(path).toLowerCase();
const inside = (root, path) => lower(path).startsWith(lower(root) + sep);
const save = (path, value) => writeFileSync(path, json(value), { flag: 'wx' });

export function productionPaths(root) {
  const sourceRoot = realpathSync(root);
  const sourceAliasRoots = [...new Set([resolve(root), resolve(process.cwd())])].filter(path => lower(realpathSync(path)) === lower(sourceRoot));
  return { sourceRoot, sourceAliasRoots, allowedOutputRoot: join(sourceRoot, 'releases/wb08-final-20261112'),
    outputRoot: join(sourceRoot, 'releases/wb08-final-20261112/r2-payload/法律文书脱敏助手-便携版'),
    logRoot: join(sourceRoot, 'artifacts/WB-08/final-closeout-20261112') };
}
function safeRelative(path) {
  assert.equal(typeof path, 'string', 'PATH_TYPE');
  assert.ok(path.length && !isAbsolute(path) && !path.includes('\\') && ![...path].some(char => char.codePointAt(0) < 32)
    && !/[<>:"|?*]/.test(path), 'PATH_UNSAFE');
  for (const part of path.split('/')) {
    assert.ok(part && part !== '.' && part !== '..' && !/[. ]$/.test(part)
      && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(part), 'PATH_COMPONENT');
  }
  return path;
}
function plain(path, allowMissing = false, checkedDirectories) {
  let current = parse(resolve(path)).root;
  for (const part of relative(current, resolve(path)).split(sep).filter(Boolean)) {
    current = join(current, part);
    if (checkedDirectories?.has(lower(current))) continue;
    if (!existsSync(current)) { if (allowMissing) return; throw new Error('SOURCE_MISSING ' + current); }
    const info = lstatSync(current);
    assert.ok(!info.isSymbolicLink(), 'REPARSE_REFUSED ' + current);
    if (info.isDirectory()) checkedDirectories?.add(lower(current));
  }
}
function sourceAlias(path, alias, physical) {
  const absolute = resolve(path);
  if (lower(absolute) === lower(alias)) return physical;
  return inside(alias, absolute) ? join(physical, relative(alias, absolute)) : absolute;
}
function identity(path) {
  const value = statSync(path, { bigint: true });
  return { size: value.size.toString(), mtimeNs: value.mtimeNs.toString(), ino: value.ino.toString(), dev: value.dev.toString() };
}
function ensureParent(path, outputRoot, checkedDirectories) {
  assert.ok(inside(outputRoot, path), 'OUTPUT_SCOPE');
  if (checkedDirectories?.has(lower(dirname(path)))) return;
  plain(dirname(path), true, checkedDirectories);
  mkdirSync(dirname(path), { recursive: true });
  plain(dirname(path), false, checkedDirectories);
}
function copyPinned(source, target, row, outputRoot, checkedDirectories, buffer) {
  plain(source, false, checkedDirectories);
  ensureParent(target, outputRoot, checkedDirectories);
  const before = identity(source);
  const input = openSync(source, 'r');
  let output;
  const digest = createHash('sha256');
  let bytes = 0;
  try {
    assert.ok(fstatSync(input).isFile(), 'SOURCE_NOT_FILE');
    output = openSync(target, 'wx');
    for (;;) {
      const count = readSync(input, buffer, 0, buffer.length, null);
      if (!count) break;
      digest.update(buffer.subarray(0, count));
      let written = 0;
      while (written < count) written += writeSync(output, buffer, written, count - written);
      bytes += count;
    }
  } finally { closeSync(input); if (output !== undefined) closeSync(output); }
  const sha256 = digest.digest('hex');
  assert.equal(bytes, row.bytes, 'CONTENT_BYTES_MISMATCH ' + row.path);
  assert.equal(sha256, row.sha256, 'CONTENT_SHA_MISMATCH ' + row.path);
  assert.deepEqual(identity(source), before, 'SOURCE_CHANGED_DURING_COPY ' + row.path);
  return { path: row.path, source: source, kind: 'main', bytes, sha256 };
}
function powerShell() {
  const candidates = [resolve(dirname(process.execPath), '../../native/powershell/pwsh.exe'),
    'C:/Program Files/PowerShell/7/pwsh.exe'];
  return candidates.find(existsSync) ?? 'pwsh';
}

// Fixed extraction core: one process and one cached central directory per ZIP.
// The plan only contains already validated destination paths and trusted row pins.
export const ZIP_CORE = String.raw`param([string]$Plan)
$ErrorActionPreference='Stop'
$p=Get-Content -LiteralPath $Plan -Raw|ConvertFrom-Json
function Assert-Plain([string]$Path) {
  $current=[IO.Path]::GetFullPath($Path)
  while($current -and $current -ne [IO.Path]::GetPathRoot($current)) {
    if(([IO.File]::GetAttributes($current) -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw "REPARSE_REFUSED $current"}
    $current=[IO.Path]::GetDirectoryName($current)
  }
}
$archives=@{};$indices=@{};$dupes=@{}
$utf8=[Text.UTF8Encoding]::new($false)
$log=[IO.StreamWriter]::new($p.resultFile,$false,$utf8)
$buffer=[byte[]]::new(1048576)
$count=0
try {
  Assert-Plain $p.outputRoot
  foreach($r in $p.rows) {
    if(-not$archives.ContainsKey($r.archive)) {
      Assert-Plain $r.archive
      $z=[IO.Compression.ZipFile]::OpenRead($r.archive)
      $archives[$r.archive]=$z
      $index=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
      $duplicates=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
      foreach($e in $z.Entries){if($index.ContainsKey($e.FullName)){[void]$duplicates.Add($e.FullName)}else{$index.Add($e.FullName,$e)}}
      $indices[$r.archive]=$index;$dupes[$r.archive]=$duplicates
    }
    if($dupes[$r.archive].Contains($r.member)){throw 'ZIP_DUPLICATE_MEMBER'}
    if(-not$indices[$r.archive].ContainsKey($r.member)){throw "ZIP_MEMBER_MISSING $($r.member)"}
    $e=$indices[$r.archive][$r.member]
    if($e.Length -ne $r.bytes){throw "CONTENT_BYTES_MISMATCH $($r.path)"}
    if(('{0:x8}' -f [uint32]$e.Crc32) -ne $r.crc32){throw "ZIP_CRC_PIN_MISMATCH $($r.path)"}
    if($e.IsEncrypted){throw 'ZIP_ENCRYPTED_MEMBER'}
    $dest=[IO.Path]::GetFullPath([IO.Path]::Combine($p.outputRoot,$r.path.Replace('/',[IO.Path]::DirectorySeparatorChar)))
    if(-not$dest.StartsWith($p.outputRoot+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'OUTPUT_SCOPE'}
    Assert-Plain ([IO.Path]::GetDirectoryName($dest))
    $input=$e.Open();$output=$null;$sha=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
    $bytes=0L
    try {
      $output=[IO.File]::Open($dest,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
      while(($n=$input.Read($buffer,0,$buffer.Length)) -gt 0){$sha.AppendData($buffer,0,$n);$output.Write($buffer,0,$n);$bytes+=$n}
      $digest=[Convert]::ToHexString($sha.GetHashAndReset()).ToLowerInvariant()
    } finally {$input.Dispose();if($output){$output.Dispose()};$sha.Dispose()}
    if($bytes -ne $r.bytes){throw "CONTENT_BYTES_MISMATCH $($r.path)"}
    if($digest -ne $r.sha256){throw "CONTENT_SHA_MISMATCH $($r.path)"}
    $log.WriteLine((@{path=$r.path;source=$r.archive;member=$r.member;kind='zip';bytes=$bytes;sha256=$digest}|ConvertTo-Json -Compress))
    $count++
    if($count % 1000 -eq 0){Write-Output "ZIP_FILES_VERIFIED=$count"}
  }
} finally {$log.Dispose();foreach($z in $archives.Values){$z.Dispose()}}
Write-Output "ZIP_FILES_VERIFIED=$count"
`;

export async function materializePayload(options) {
  const { manifestRaw, manifestSha256, carrierMap, progress = () => {} } = options;
  // Job-local directory witnesses avoid repeating hundreds of thousands of
  // metadata calls. Content pins are still checked on every copied file. This
  // read-only source workflow does not claim protection against hostile rename
  // races after a directory was checked.
  const checkedDirectories = new Set();
  assert.ok(Buffer.isBuffer(manifestRaw), 'MANIFEST_BUFFER');
  assert.equal(hash(manifestRaw), manifestSha256, 'MANIFEST_SHA_MISMATCH');
  const manifest = JSON.parse(manifestRaw.toString('utf8'));
  assert.ok(Array.isArray(manifest.entries), 'MANIFEST_ENTRIES');
  const entries = new Map();
  const folded = new Set();
  for (const row of manifest.entries) {
    safeRelative(row.path);
    assert.ok(Number.isSafeInteger(row.bytes) && row.bytes >= 0 && /^[0-9a-f]{64}$/.test(row.sha256), 'MANIFEST_ROW');
    assert.notEqual(row.path.toLowerCase(), '便携清单.json', 'MANIFEST_SELF_ENTRY');
    assert.ok(!folded.has(row.path.toLowerCase()), 'DUPLICATE_DESTINATION');
    folded.add(row.path.toLowerCase()); entries.set(row.path, row);
  }
  for (const path of folded) {
    let parent = path;
    while (parent.includes('/')) { parent = parent.slice(0, parent.lastIndexOf('/')); assert.ok(!folded.has(parent), 'ANCESTOR_DESTINATION'); }
  }
  const aliasRoot = resolve(options.sourceRoot);
  const sourceRoot = realpathSync(aliasRoot); // The known project C: -> E: junction is resolved once.
  const aliases = [aliasRoot, ...(options.sourceAliasRoots ?? [])].map(path => resolve(path));
  for (const alias of aliases) assert.equal(lower(realpathSync(alias)), lower(sourceRoot), 'SOURCE_ROOT_ALIAS_MISMATCH');
  const normalizeSource = path => aliases.reduce((current, alias) => sourceAlias(current, alias, sourceRoot), resolve(path));
  const outputRoot = resolve(normalizeSource(options.outputRoot));
  const allowedOutputRoot = resolve(normalizeSource(options.allowedOutputRoot));
  assert.ok(inside(allowedOutputRoot, outputRoot), 'OUTPUT_SCOPE');
  assert.ok(lower(outputRoot) !== lower(sourceRoot) && !inside(outputRoot, sourceRoot), 'OUTPUT_SOURCE_OVERLAP');
  plain(outputRoot, true, checkedDirectories);
  assert.ok(!existsSync(outputRoot), 'OUTPUT_EXISTS');
  const logRoot = resolve(options.logRoot);
  assert.ok(!inside(outputRoot, logRoot) && lower(logRoot) !== lower(outputRoot), 'LOG_OUTPUT_OVERLAP');
  plain(logRoot, true, checkedDirectories);
  for (const name of ['materialize-files.jsonl', 'materialize-receipt.json', 'materialize-zip-files.jsonl',
    'materialize-zip-plan.json', 'materialize-zip-core.ps1', 'materialize-derived-zod-carrier.json',
    'materialize-zip.stdout.log', 'materialize-zip.stderr.log']) {
    assert.ok(!existsSync(join(logRoot, name)), 'LOG_COLLISION ' + name);
  }
  const carriers = new Map();
  const archives = new Map();
  for (const row of [...(carrierMap.rows ?? []), ...(options.dependencyCarrierRows ?? [])]) {
    const expected = entries.get(row.path);
    assert.ok(expected && (row.verified || row.planFromTrustedManifest) && row.bytes === expected.bytes && row.sha256 === expected.sha256, 'CARRIER_PIN_MISMATCH');
    assert.ok(!carriers.has(row.path), 'CARRIER_DUPLICATE');
    safeRelative(row.member);
    assert.ok(/^[0-9a-f]{8}$/.test(row.memberCrc32), 'CARRIER_CRC_PIN');
    const archive = resolve(normalizeSource(row.verifiedZip));
    plain(archive, false, checkedDirectories);
    assert.ok(!inside(outputRoot, archive) && lower(archive) !== lower(outputRoot), 'OUTPUT_SOURCE_OVERLAP');
    const before = identity(archive);
    assert.equal(Number(before.size), row.archiveBytes, 'CARRIER_ARCHIVE_BYTES');
    if (!archives.has(archive)) archives.set(archive, { path: archive, before,
      sha256: Number(before.size) <= 16 * 1024 * 1024 ? hash(readFileSync(archive)) : null });
    carriers.set(row.path, { ...row, archive });
  }
  let electronRoot;
  const mainSources = new Map();
  for (const row of entries.values()) {
    if (carriers.has(row.path)) continue;
    let source;
    if (row.path.startsWith('runtime/electron/')) {
      electronRoot ??= realpathSync(join(sourceRoot, 'node_modules/electron/dist'));
      assert.ok(inside(sourceRoot, electronRoot), 'ELECTRON_ROOT_OUTSIDE_MAIN');
      source = join(electronRoot, row.path.slice('runtime/electron/'.length));
    } else source = join(sourceRoot, row.path);
    plain(source, false, checkedDirectories);
    assert.ok(!inside(outputRoot, source) && lower(source) !== lower(outputRoot), 'OUTPUT_SOURCE_OVERLAP');
    mainSources.set(row.path, source);
  }
  mkdirSync(logRoot, { recursive: true });
  mkdirSync(outputRoot, { recursive: true });
  const fileLogPath = join(logRoot, 'materialize-files.jsonl');
  let fileLog;
  const sourceCounts = { main: { files: 0, bytes: 0 }, zip: { files: 0, bytes: 0 }, manifest: { files: 1, bytes: manifestRaw.length } };
  let fileLogClosed = true;
  const copyBuffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    fileLog = openSync(fileLogPath, 'wx'); fileLogClosed = false;
    for (const row of entries.values()) {
      if (carriers.has(row.path)) continue;
      const copied = copyPinned(mainSources.get(row.path), join(outputRoot, row.path), row, outputRoot, checkedDirectories, copyBuffer);
      writeSync(fileLog, JSON.stringify(copied) + '\n');
      sourceCounts.main.files++; sourceCounts.main.bytes += copied.bytes;
      if (sourceCounts.main.files % 2000 === 0) progress({ phase: 'main', ...sourceCounts.main });
    }
    closeSync(fileLog); fileLogClosed = true;
    const zipRows = [...carriers.values()].map(row => ({ path: row.path, archive: row.archive, member: row.member,
      bytes: row.bytes, sha256: row.sha256, crc32: row.memberCrc32 }));
    if (zipRows.length) {
      for (const row of zipRows) ensureParent(join(outputRoot, row.path), outputRoot, checkedDirectories);
      const resultFile = join(logRoot, 'materialize-zip-files.jsonl');
      const planFile = join(logRoot, 'materialize-zip-plan.json');
      const coreFile = join(logRoot, 'materialize-zip-core.ps1');
      save(planFile, { outputRoot, resultFile, rows: zipRows });
      if (options.dependencyCarrierRows?.length) save(join(logRoot, 'materialize-derived-zod-carrier.json'), {
        reason: 'Use ordinary ZIP member bytes instead of following the Main PNPM zod junction',
        sourceManifestSha256: manifestSha256, rows: options.dependencyCarrierRows });
      writeFileSync(coreFile, ZIP_CORE, { flag: 'wx' });
      progress({ phase: 'zip', files: zipRows.length, archives: archives.size });
      const child = spawnSync(options.powerShellPath ?? powerShell(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', coreFile, '-Plan', planFile],
        { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
      writeFileSync(join(logRoot, 'materialize-zip.stdout.log'), child.stdout ?? '', { flag: 'wx' });
      writeFileSync(join(logRoot, 'materialize-zip.stderr.log'), child.stderr ?? String(child.error ?? ''), { flag: 'wx' });
      assert.equal(child.status, 0, 'ZIP_EXTRACTION_FAILED ' + (child.stderr ?? child.error ?? ''));
      const results = readFileSync(resultFile, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
      assert.equal(results.length, zipRows.length, 'ZIP_RESULT_COUNT');
      const seen = new Set();
      for (const row of results) {
        assert.ok(!seen.has(row.path), 'ZIP_RESULT_DUPLICATE'); seen.add(row.path);
        const expected = entries.get(row.path);
        assert.ok(carriers.has(row.path) && expected.bytes === row.bytes && expected.sha256 === row.sha256, 'ZIP_RESULT_PIN');
        sourceCounts.zip.files++; sourceCounts.zip.bytes += row.bytes;
      }
    }
    const archiveResults = [...archives.values()].map(archive => {
      const after = identity(archive.path);
      assert.deepEqual(after, archive.before, 'ARCHIVE_CHANGED_DURING_READ');
      const afterSha = archive.sha256 ? hash(readFileSync(archive.path)) : null;
      assert.equal(afterSha, archive.sha256, 'SMALL_ARCHIVE_SHA_CHANGED');
      return { ...archive, after, afterSha256: afterSha, unchanged: true,
        unchangedEvidence: archive.sha256 ? 'whole-file SHA256 and size/mtime/file identity; read-only ZIP open'
          : 'size/mtime/file identity and trusted SHA256 of every used member; read-only ZIP open; whole archive SHA256 not recomputed' };
    });
    writeFileSync(join(outputRoot, '便携清单.json'), manifestRaw, { flag: 'wx' });
    let actualFiles = 0; let actualBytes = 0;
    const visit = path => { for (const entry of readdirSync(path, { withFileTypes: true })) {
      const file = join(path, entry.name); assert.ok(!entry.isSymbolicLink(), 'OUTPUT_REPARSE');
      if (entry.isDirectory()) visit(file); else { assert.ok(entry.isFile(), 'OUTPUT_NONFILE'); actualFiles++; actualBytes += statSync(file).size; }
    } };
    visit(outputRoot);
    const expectedBytes = manifest.entries.reduce((sum, row) => sum + row.bytes, manifestRaw.length);
    assert.equal(actualFiles, manifest.entries.length + 1, 'OUTPUT_FILE_COUNT');
    assert.equal(actualBytes, expectedBytes, 'OUTPUT_TOTAL_BYTES');
    const receipt = { schemaVersion: 1, status: 'MATERIALIZED_EXACT_R2_BASELINE', outputRoot, sourceRoot,
      manifestSha256, manifestBytes: manifestRaw.length, files: actualFiles, bytes: actualBytes,
      sourceCounts, archives: archiveResults, electronRoot: electronRoot ?? null,
      perFileLogs: [fileLogPath, ...(zipRows.length ? [join(logRoot, 'materialize-zip-files.jsonl')] : [])],
      validation: 'Every payload file SHA256 and byte count checked while copying; exact trusted manifest raw bytes; output inventory counts/sizes checked without rereading large model',
      pathValidationLimit: 'Job-local verified directory metadata is cached; all initial reparse points refused, trusted root aliases explicit; no hostile concurrent filesystem isolation claim',
      productExecuted: false, sourceWritten: false, runtimeJunctionCreated: false, completedAt: new Date().toISOString() };
    save(join(logRoot, 'materialize-receipt.json'), receipt);
    return receipt;
  } catch (error) {
    if (!fileLogClosed) closeSync(fileLog);
    const path = join(logRoot, 'materialize-receipt.json');
    if (!existsSync(path)) save(path, { schemaVersion: 1, status: 'FAILED_STAGE_PRESERVED', outputRoot,
      error: error.message, sourceCounts, sourceWritten: false, productExecuted: false });
    throw error;
  }
}

export function loadProductionInputs(root) {
  const paths = productionPaths(root);
  const zipPath = join(root, 'artifacts/WB-08/readonly-r2-audit-20261112/package/WB08-只读版本核对-20261112.zip');
  const manifestRaw = readEntry(zipPath, 'WB08-ReadOnly-R2-Audit/trusted-r2-manifest.json').data;
  assert.equal(manifestRaw.length, TRUSTED_R2.bytes, 'MANIFEST_BYTES');
  assert.equal(hash(manifestRaw), TRUSTED_R2.sha256, 'MANIFEST_SHA_MISMATCH');
  assert.equal(JSON.parse(manifestRaw).entries.length, TRUSTED_R2.entries, 'MANIFEST_COUNT');
  const mapRaw = readFileSync(join(paths.logRoot, 'carrier-archive-map.json'));
  const verification = JSON.parse(readFileSync(join(paths.logRoot, 'carrier-archive-verification.json')));
  assert.ok(verification.passed && hash(mapRaw) === verification.mapSha256, 'CARRIER_MAP_VERIFICATION_PIN');
  const archive = join(paths.sourceRoot, 'releases/portable/WB08-UI-20261023-software-only.zip');
  const directory = readCentralDirectory(archive);
  const archiveBytes = statSync(archive).size;
  const dependencyCarrierRows = JSON.parse(manifestRaw).entries.filter(row => row.role === 'dependency').map(row => {
    assert.ok(row.path.startsWith('node_modules/zod/'), 'DEPENDENCY_SCOPE_CHANGED');
    const members = directory.filter(entry => entry.name === row.path || entry.name.endsWith('/' + row.path));
    assert.equal(members.length, 1, 'ZOD_ARCHIVE_MEMBER_NOT_UNIQUE');
    assert.equal(members[0].bytes, row.bytes, 'ZOD_ARCHIVE_MEMBER_BYTES');
    return { ...row, planFromTrustedManifest: true, verifiedZip: archive, archiveBytes,
      member: members[0].name, memberCrc32: members[0].crc.toString(16).padStart(8, '0') };
  });
  assert.equal(dependencyCarrierRows.length, 258, 'ZOD_DEPENDENCY_COUNT');
  return { ...paths, manifestRaw, manifestSha256: TRUSTED_R2.sha256, carrierMap: JSON.parse(mapRaw), dependencyCarrierRows };
}
export async function main() {
  assert.equal(process.argv.length, 2, 'CLI_NO_ARGUMENTS');
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const receipt = await materializePayload({ ...loadProductionInputs(root), progress: update => console.log(JSON.stringify(update)) });
  console.log(JSON.stringify({ status: receipt.status, outputRoot: receipt.outputRoot, files: receipt.files, bytes: receipt.bytes }));
}
export function isDirectInvocation(script, moduleUrl) {
  return lower(realpathSync(script)) === lower(realpathSync(fileURLToPath(moduleUrl)));
}
if (process.argv[1] && isDirectInvocation(process.argv[1], import.meta.url)) {
  main().catch(error => { console.error(error.stack ?? error); process.exitCode = 1; });
}
