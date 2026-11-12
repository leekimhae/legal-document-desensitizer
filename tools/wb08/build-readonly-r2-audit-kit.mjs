import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readCentralDirectory, readEntry } from '../portable/zip-read.mjs';
import { measureBuffer, writeArchive } from '../portable/zip-write.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const coreScript = join(repoRoot, 'tools/wb08/audit-installed-r2.ps1');
const archiveRoot = 'WB08-ReadOnly-R2-Audit';
const zipName = 'WB08-只读版本核对-20261112.zip';
const appRoot = 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版';
const sourceZipPath = 'artifacts/WB-08/cm17-text-r2-20261111/package/WB08-CM17-TXT修复包-R2-20261111.zip';
const manifestMember = 'WB08-CM17-R2/payload/便携清单.json';
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bomAscii = text => {
  assert.ok([...text].every(character => character.charCodeAt(0) < 128), 'LAUNCHER_MUST_BE_ASCII');
  return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text.replace(/\r?\n/gu, '\r\n'), 'ascii')]);
};

export const TRUSTED_R2 = Object.freeze({
  commit: 'c1c30fb2',
  sourceZipPath,
  sourceZipBytes: 2_176_439,
  sourceZipSha256: '971bda47cc35f6e10953a0d804a98db65327ec453df5fde841ea76ba398e7d8d',
  manifestMember,
  manifestBytes: 7_231_783,
  manifestSha256: '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b',
  rows: 30_452,
  totalEntries: 30_453,
  totalBytes: 3_851_285_760,
});

/** Read original Git blob bytes, never the working-tree ZIP or source directory. */
export function loadTrustedR2Manifest() {
  const run = spawnSync('git', ['show', `${TRUSTED_R2.commit}:${sourceZipPath}`], {
    cwd: repoRoot, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  });
  assert.ifError(run.error);
  assert.equal(run.status, 0, 'TRUSTED_GIT_ZIP_UNAVAILABLE: ' + run.stderr.toString('utf8'));
  assert.equal(run.stdout.length, TRUSTED_R2.sourceZipBytes, 'TRUSTED_ZIP_BYTES');
  assert.equal(sha(run.stdout), TRUSTED_R2.sourceZipSha256, 'TRUSTED_ZIP_SHA256');
  const temporary = mkdtempSync(join(tmpdir(), 'wb08-task2-trusted-'));
  let verified = false;
  try {
    const original = join(temporary, 'git-original.zip');
    writeFileSync(original, run.stdout, { flag: 'wx' });
    const entries = readCentralDirectory(original);
    assert.equal(entries.length, 18, 'TRUSTED_ZIP_MEMBER_COUNT');
    assert.equal(new Set(entries.map(entry => entry.name)).size, entries.length, 'TRUSTED_ZIP_DUPLICATE');
    let raw;
    for (const entry of entries) {
      const result = readEntry(original, entry.name);
      assert.ok(result.crcAgrees && result.sizeAgrees, 'TRUSTED_ZIP_CRC_SIZE: ' + entry.name);
      if (entry.name === manifestMember) raw = result.data;
    }
    assert.ok(raw, 'TRUSTED_MANIFEST_MISSING');
    assert.equal(raw.length, TRUSTED_R2.manifestBytes, 'TRUSTED_MANIFEST_BYTES');
    assert.equal(sha(raw), TRUSTED_R2.manifestSha256, 'TRUSTED_MANIFEST_SHA256');
    const manifest = JSON.parse(raw.toString('utf8'));
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.selfDigestExcluded, '便携清单.json');
    assert.equal(manifest.entries.length, TRUSTED_R2.rows);
    assert.equal(manifest.declaredEntries, TRUSTED_R2.totalEntries);
    assert.equal(manifest.declaredBytes, TRUSTED_R2.totalBytes);
    assert.equal(manifest.entries.reduce((total, row) => total + row.bytes, raw.length), TRUSTED_R2.totalBytes);
    verified = true;
    return {
      raw,
      sourceZip: { gitCommit: TRUSTED_R2.commit, gitPath: sourceZipPath, bytes: run.stdout.length, sha256: sha(run.stdout), verifiedMembers: entries.length },
    };
  } catch (error) {
    throw new Error(`${error.message}; temporary evidence retained: ${temporary}`, { cause: error });
  } finally {
    if (verified) {
      assert.equal(dirname(resolve(temporary)), resolve(tmpdir()), 'TEMP_CLEANUP_PARENT');
      assert.ok(temporary.startsWith(join(tmpdir(), 'wb08-task2-trusted-')), 'TEMP_CLEANUP_PREFIX');
      rmSync(temporary, { recursive: true });
    }
  }
}

function launcher(expectedManifestSha256) {
  assert.match(expectedManifestSha256, /^[a-f0-9]{64}$/u);
  const sharedIdentity = readFileSync(coreScript, 'utf8').split('# WB08-PATH-IDENTITY-BEGIN')[1]?.split('# WB08-PATH-IDENTITY-END')[0];
  assert.ok(sharedIdentity?.includes('function Get-WB08PhysicalPathIdentity'), 'SHARED_PATH_IDENTITY_REQUIRED');
  return bomAscii(`# This launcher never creates output before the core validates its location.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
${sharedIdentity}
try {
    $kitRoot = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\\', '/')
    $configPath = Join-Path $kitRoot 'config.json'
    $config = [IO.File]::ReadAllText($configPath, [Text.Encoding]::UTF8) | ConvertFrom-Json
    if (-not ($config.AppRoot -is [string]) -or -not [IO.Path]::IsPathRooted($config.AppRoot)) {
        throw 'CONFIG_APPROOT_MUST_BE_ABSOLUTE'
    }
    $appRoot = [IO.Path]::GetFullPath($config.AppRoot).TrimEnd('\\', '/')
    Assert-WB08PlainPathChain $kitRoot
    Assert-WB08PlainPathChain $appRoot
    $kitIdentity = Get-WB08PhysicalPathIdentity $kitRoot
    $appIdentity = Get-WB08PhysicalPathIdentity $appRoot
    $kitPrefix = $kitIdentity + [IO.Path]::DirectorySeparatorChar
    $appPrefix = $appIdentity + [IO.Path]::DirectorySeparatorChar
    $comparison = [StringComparison]::OrdinalIgnoreCase
    if ($kitIdentity.Equals($appIdentity, $comparison) -or $kitIdentity.StartsWith($appPrefix, $comparison) -or $appIdentity.StartsWith($kitPrefix, $comparison)) {
        throw 'TOOLKIT_AND_APPROOT_OVERLAP: extract this toolkit outside the application directory'
    }
    # Reject an alias that could put output inside the source by another name.
    $ancestor = $kitRoot
    while ($ancestor) {
        $item = Get-Item -LiteralPath $ancestor -Force -ErrorAction Stop
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw 'TOOLKIT_REPARSE_ANCESTOR'
        }
        $parent = [IO.Path]::GetDirectoryName($ancestor)
        if ($parent -eq $ancestor) { break }
        $ancestor = $parent
    }
    $runName = 'run-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '-' + [Guid]::NewGuid().ToString('N')
    $outputDirectory = Join-Path (Join-Path $kitRoot 'results') $runName
    $manifestPath = Join-Path $kitRoot 'trusted-r2-manifest.json'
    $expectedManifestSha256 = '${expectedManifestSha256}'
    & (Join-Path $kitRoot 'audit-installed-r2.ps1') -AppRoot $appRoot -ManifestPath $manifestPath -ExpectedManifestSha256 $expectedManifestSha256 -OutputDirectory $outputDirectory
    $auditExit = $LASTEXITCODE
    if ($auditExit -notin @(0, 1, 2)) { $auditExit = 2 }
    Write-Host ('Audit exit code: ' + $auditExit)
    Write-Host ('Report (if created): ' + (Join-Path $outputDirectory 'report.json'))
    exit $auditExit
} catch {
    Write-Host ('AUDIT_LAUNCH_REJECTED: ' + $_.Exception.Message)
    exit 2
}
`);
}

function readme(testFixture) {
  return Buffer.from((testFixture ? '【仅合成测试夹，禁止当作现场包】\r\n' : '') +
`WB08 原机 R2 完整目录只读版本核对（2026-11-12）

这是独立核对工具，不是软件安装包。无需管理员权限，不安装依赖、不启动软件。
只读取给定软件目录并计算全部普通文件的 SHA256。隐藏文件也计入；不执行其中任何程序、脚本或模型。
可信清单来自 Git c1c30fb2 的 R2 原始修复 ZIP；不采用被核目录提供的清单作为信任锚。

请按这一组步骤操作一次：
1. 完整解压本 ZIP 到“法律文书脱敏助手-便携版”之外的独立文件夹，例如桌面“WB08版本核对”。
   工具文件夹和软件目录不能互相包含，也不能放在联接/符号链接路径中。不要在压缩包预览内运行。
2. 双击 01-run.cmd，使用普通用户权限。无需复制粘贴多行命令，也无需以管理员身份运行。
   默认核对目标在 config.json 的 AppRoot 中，已填本轮指定原机路径：
   ${appRoot}
   脚本会显示进度。需要读取约 3.85GB、30453 个文件，完成前请保持窗口打开并避免改动软件目录。
3. 完成后只需将窗口显示的 results\\run-时间-GUID\\report.json 一次回交。
   每次运行均生成独立结果目录；旧结果不会覆盖。不需要重复旧案、扫描件、OCR、自检或 G/full。

退出码 0：此轮文件身份与固定 R2 清单精确一致。
退出码 1：发现缺失、多余、变化、不可读等差异；请回交报告，不要修复或删除原文件。
退出码 2：路径安全、重解析或输入条件不满足，拒绝核对；如已生成报告，回交报告。
若拒绝时未生成 report.json，请回交终端完整错误截图；无需自行改路径后反复重试。
脚本没有读取目标的权限时不会请求提权，也不更改访问权限。

本工具只写自身旁的 results，不改写或删除软件目录、旧工作区和系统配置。
PASS/退出 0 只证明此轮文件身份，不证明软件功能通过、独立干净环境通过、允许分发或 WB09 通过。
报告 productExecuted=false，所有功能/验收/分发门禁仍为 false。
01-run.cmd 中 ExecutionPolicy Bypass 仅用于本次 PowerShell 进程，不修改系统执行策略。
kit-manifest.json 记录其余工具包成员的大小与 SHA256；外部 ZIP 摘要随交付提供。
`.replace(/\r?\n/gu, '\r\n'), 'utf8');
}

async function build({ outputDirectory, manifestBytes, expectedManifestSha256, targetAppRoot, testFixture, sourceZip }) {
  assert.equal(sha(manifestBytes), expectedManifestSha256, 'BUILD_MANIFEST_SHA256');
  const parsed = JSON.parse(manifestBytes.toString('utf8'));
  const files = new Map([
    ['01-run.cmd', Buffer.from('@echo off\r\nsetlocal DisableDelayedExpansion\r\n"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-audit.ps1"\r\nset "auditExit=%errorlevel%"\r\necho.\r\necho Audit exit code: %auditExit%\r\npause\r\nexit /b %auditExit%\r\n', 'ascii')],
    ['run-audit.ps1', launcher(expectedManifestSha256)],
    ['audit-installed-r2.ps1', readFileSync(coreScript)],
    ['trusted-r2-manifest.json', manifestBytes],
    ['config.json', json({ schemaVersion: 1, AppRoot: targetAppRoot, testFixture })],
    ['使用说明.txt', readme(testFixture)],
  ]);
  const members = [...files].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha(bytes) })).sort((left, right) => left.path.localeCompare(right.path, 'en'));
  files.set('kit-manifest.json', json({
    schemaVersion: 1, task: 'WB08-READONLY-R2-AUDIT-20261112', testFixture,
    manifestSha256: expectedManifestSha256, selfDigestExcluded: 'kit-manifest.json', members,
  }));
  mkdirSync(outputDirectory, { recursive: true });
  const zipPath = resolve(outputDirectory, testFixture ? 'fixture-audit.zip' : zipName);
  await writeArchive(zipPath, [...files].map(([name, bytes]) => ({ name: archiveRoot + '/' + name, ...measureBuffer(bytes, 'deflate') })));
  const actualNames = readCentralDirectory(zipPath).map(entry => entry.name).sort();
  assert.deepEqual(actualNames, [...files.keys()].map(name => archiveRoot + '/' + name).sort(), 'KIT_MEMBERS');
  const verifiedMembers = [];
  for (const [name, bytes] of files) {
    const actual = readEntry(zipPath, archiveRoot + '/' + name);
    assert.ok(actual.crcAgrees && actual.sizeAgrees, 'KIT_CRC_SIZE: ' + name);
    assert.equal(actual.sha256, sha(bytes), 'KIT_SHA256: ' + name);
    verifiedMembers.push({ path: name, bytes: actual.bytes, crc32: actual.crc, sha256: actual.sha256 });
  }
  const zipBytes = readFileSync(zipPath);
  const receipt = {
    schemaVersion: 1, zipPath, archiveName: testFixture ? 'fixture-audit.zip' : zipName,
    bytes: zipBytes.length, sha256: sha(zipBytes), testFixture,
    sourceZip, manifest: { bytes: manifestBytes.length, sha256: expectedManifestSha256, rows: parsed.entries.length, totalEntries: parsed.declaredEntries, totalBytes: parsed.declaredBytes },
    verifiedMembers, productExecuted: false,
    gates: { productAcceptance: false, cleanEnvironmentAcceptance: false, distribution: false, WB09: false },
  };
  writeFileSync(join(outputDirectory, 'build-summary.json'), json(receipt));
  writeFileSync(zipPath + '.sha256.txt', `${receipt.sha256}  ${receipt.archiveName}\r\n`, 'utf8');
  return receipt;
}

/** Production entry: no fixture path, digest or manifest override is accepted. */
export async function buildReadonlyR2AuditKit({ outputDirectory = join(repoRoot, 'artifacts/WB-08/readonly-r2-audit-20261112/package') } = {}) {
  const trusted = loadTrustedR2Manifest();
  return build({ outputDirectory, manifestBytes: trusted.raw, expectedManifestSha256: TRUSTED_R2.manifestSha256, targetAppRoot: appRoot, testFixture: false, sourceZip: trusted.sourceZip });
}

/** Explicitly named test-only entry; never writes the production archive name. */
export async function buildFixtureAuditKit({ outputDirectory, appRoot: fixtureAppRoot, manifestBytes, expectedManifestSha256 }) {
  assert.ok(outputDirectory && fixtureAppRoot && Buffer.isBuffer(manifestBytes), 'FIXTURE_ARGUMENTS');
  assert.notEqual(expectedManifestSha256, TRUSTED_R2.manifestSha256, 'FIXTURE_CANNOT_USE_PRODUCTION_MANIFEST');
  return build({ outputDirectory, manifestBytes, expectedManifestSha256, targetAppRoot: fixtureAppRoot, testFixture: true, sourceZip: null });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--output'), 'Usage: node tools/wb08/build-readonly-r2-audit-kit.mjs [--output directory]');
  const result = await buildReadonlyR2AuditKit(args.length ? { outputDirectory: resolve(args[1]) } : {});
  console.log(JSON.stringify(result, null, 2));
}
