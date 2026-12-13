import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  assembleInstaller, buildInstallerBinaries, readInstallerTrailer,
} from '../../tools/installer/build-installer.mjs';
import { PS_SHORTCUT_HELPER } from '../../tools/installer/shortcut-io.mjs';
import { digestFile, digestHex, measureBuffer, writeArchive } from '../../tools/portable/zip-write.mjs';
import { buildPortableLauncher } from '../../tools/windows/build-portable-launcher.mjs';

const rootDir = fileURLToPath(new URL('../..', import.meta.url));
const product = '材料脱敏助手';
const publisher = '金桥百信（深圳）律师事务所 李金海';
const launcher = `${product}.exe`;
const archiveRoot = 'CaseRedactor-Paddle';
const deepPath = [...Array(5).fill('nested-resources-for-testing-long-windows-paths'), '深层文件.txt'].join('/');
const testKeyRoot = 'Software\\CaseRedactorTestUninstall';
const windowsOnly = { skip: process.platform !== 'win32' };

function run(file, args, env, cwd, expected = 0) {
  const result = spawnSync(file, args, { env, cwd, windowsHide: true, encoding: 'utf8', timeout: 90000 });
  if (result.error) throw result.error;
  const logIndex = args.indexOf('--log');
  const log = logIndex >= 0 ? args[logIndex + 1] : null;
  const detail = result.status !== expected && log && existsSync(log) ? readFileSync(log, 'utf8') : '';
  assert.equal(result.status, expected, [file, ...args, result.stdout, result.stderr, detail].join(' '));
  return result.stdout.trim();
}

function powershell(box, script, extraEnv = {}) {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
    '$hive = [Microsoft.Win32.Registry]::CurrentUser',
    script,
  ].join('\n');
  const exe = join(box.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  return run(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command],
    { ...box.env, ...extraEnv }, box.root);
}

async function withSandbox(body) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'case-installer-')));
  const profile = join(root, 'profile');
  const local = join(profile, 'AppData/Local');
  const desktop = join(profile, 'Desktop');
  const menu = join(profile, 'AppData/Roaming/Start Menu/Programs');
  const temp = join(root, 'temp');
  const subkey = `${testKeyRoot}\\${randomUUID()}`;
  const box = {
    root, local, desktop, menu, subkey, install: join(root, '安装 测试'),
    env: {
      SystemRoot: process.env.SystemRoot, WINDIR: process.env.SystemRoot,
      ComSpec: join(process.env.SystemRoot, 'System32/cmd.exe'),
      PATH: join(process.env.SystemRoot, 'System32'), USERPROFILE: profile,
      LOCALAPPDATA: local, APPDATA: join(profile, 'AppData/Roaming'), TEMP: temp, TMP: temp,
      INSTALL_TEST_KEY: subkey, INSTALL_TEST_PARENT: testKeyRoot,
    },
  };
  let parentExisted = true;
  try {
    for (const path of [local, desktop, menu, temp]) mkdirSync(path, { recursive: true });
    parentExisted = powershell(box, `
      $parent = $hive.OpenSubKey($env:INSTALL_TEST_PARENT)
      if ($parent) { $parent.Close(); 'present' } else { 'absent' }
    `) === 'present';
    await body(box);
  } finally {
    try {
      // Only the generated leaf is recursive. A parallel suite may own a sibling.
      powershell(box, `
        $hive.DeleteSubKeyTree($env:INSTALL_TEST_KEY, $false)
        if ($env:REMOVE_EMPTY_PARENT -eq 'yes') {
          $parent = $hive.OpenSubKey($env:INSTALL_TEST_PARENT)
          if ($parent) {
            try { $empty = !$parent.SubKeyCount -and !$parent.ValueCount } finally { $parent.Close() }
            if ($empty) {
              try { $hive.DeleteSubKey($env:INSTALL_TEST_PARENT, $false) }
              catch [System.InvalidOperationException] { } # a sibling was created concurrently
            }
          }
        }`, { REMOVE_EMPTY_PARENT: parentExisted ? 'no' : 'yes' });
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });
    }
  }
}

async function makeInstaller(box, version) {
  const entries = [
    [launcher, 'synthetic launcher, used only with --no-launch'],
    ['runtime/electron/electron.exe', 'synthetic Electron'],
    ...['png', 'ico'].map(extension => {
      const path = 'desktop/assets/app-icon.' + extension;
      return [path, readFileSync(join(rootDir, path))];
    }),
    [deepPath, 'long-path fixture'],
    [version === '0.1.0' ? 'stale-v1.txt' : 'new-v2.txt', version],
  ].map(([path, text]) => ({
    path, name: `${archiveRoot}/${path}`, ...measureBuffer(Buffer.from(text), 'deflate'),
  }));
  const manifest = {
    schemaVersion: 1, appVersion: '0.1.0', archiveRoot,
    declaredEntries: entries.length + 1, declaredBytes: 0,
    files: entries.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
  };
  const otherBytes = entries.reduce((total, entry) => total + entry.bytes, 0);
  // The decimal byte count includes the manifest's own UTF-8 representation.
  let document = Buffer.from(JSON.stringify(manifest));
  while (manifest.declaredBytes !== otherBytes + document.length) {
    manifest.declaredBytes = otherBytes + document.length;
    document = Buffer.from(JSON.stringify(manifest));
  }
  entries.push({ name: `${archiveRoot}/便携清单.json`, ...measureBuffer(document, 'deflate') });
  const zipPath = join(box.root, `payload-${version}.zip`);
  await writeArchive(zipPath, entries);
  return { zipPath, ...await assembleInstaller({
    rootDir, zipPath, outPath: join(box.root, `Setup-${version}.exe`),
    stubOutDir: join(box.root, 'native'), appVersionOverride: version === '0.1.0' ? undefined : version,
  }) };
}

function runSetup(box, file, mode, logName, expected = 0, dir = box.install) {
  run(file, [mode, '--no-launch', '--dir', dir, '--desktop-shortcut', '--start-menu',
    '--desktop-dir', box.desktop, '--start-menu-dir', box.menu, '--registry-subkey', box.subkey,
    '--log', join(box.root, logName)], box.env, box.root, expected);
}

function readRegistry(box) {
  return JSON.parse(powershell(box, `
    $key = $hive.OpenSubKey($env:INSTALL_TEST_KEY)
    if ($null -eq $key) { 'null' } else {
      try {
        $row = @{}
        foreach ($name in $key.GetValueNames()) { $row[$name] = $key.GetValue($name) }
        ConvertTo-Json -InputObject $row -Compress
      } finally { $key.Close() }
    }`));
}

function readShortcut(box, file) {
  assert.ok(existsSync(file), file);
  return JSON.parse(powershell(box, `
    ${PS_SHORTCUT_HELPER}
    $v = [UnicodeShortcut]::Read($env:INSTALL_TEST_LINK)
    @{ target = $v[0]; workdir = $v[1]; icon = $v[2] } | ConvertTo-Json -Compress
  `, { INSTALL_TEST_LINK: file }));
}

function assertPe64(bytes) {
  assert.equal(bytes.toString('ascii', 0, 2), 'MZ');
  const pe = bytes.readUInt32LE(0x3c);
  assert.equal(bytes.toString('ascii', pe, pe + 4), 'PE\0\0');
  assert.equal(bytes.readUInt16LE(pe + 4), 0x8664, 'AMD64 machine');
  assert.equal(bytes.readUInt16LE(pe + 24), 0x20b, 'PE32+ optional header');
  return pe;
}

// Read the resource Windows actually displays, including the icon group's individual PNGs.
function peResource(bytes, pe, typeId, nameId) {
  const optional = pe + 24;
  const firstSection = optional + bytes.readUInt16LE(pe + 20);
  function fileOffset(rva) {
    for (let i = 0; i < bytes.readUInt16LE(pe + 6); i++) {
      const section = firstSection + 40 * i;
      const delta = rva - bytes.readUInt32LE(section + 12);
      if (delta >= 0 && delta < bytes.readUInt32LE(section + 16)) {
        return bytes.readUInt32LE(section + 20) + delta;
      }
    }
    assert.fail(`PE RVA outside file sections: ${rva}`);
  }
  const resources = fileOffset(bytes.readUInt32LE(optional + 112 + 2 * 8));
  function resourceEntry(dir, id, isDirectory) {
    const count = bytes.readUInt16LE(dir + 12) + bytes.readUInt16LE(dir + 14);
    for (let i = 0; i < count; i++) {
      const pos = dir + 16 + 8 * i;
      if (id !== null && bytes.readUInt32LE(pos) !== id) continue;
      const offset = bytes.readUInt32LE(pos + 4);
      assert.equal(Boolean(offset >>> 31), isDirectory);
      return resources + (offset & 0x7fffffff);
    }
    assert.fail(`Missing PE resource entry: ${id}`);
  }
  const type = resourceEntry(resources, typeId, true);
  const name = resourceEntry(type, nameId, true);
  const data = resourceEntry(name, null, false);
  const start = fileOffset(bytes.readUInt32LE(data));
  return bytes.subarray(start, start + bytes.readUInt32LE(data + 4));
}

function assertBrandIcon(bytes) {
  const icon = readFileSync(join(rootDir, 'desktop/assets/app-icon.ico'));
  const pe = assertPe64(bytes);
  const group = peResource(bytes, pe, 14, null); // RT_GROUP_ICON
  assert.deepEqual(group.subarray(0, 6), icon.subarray(0, 6));
  for (let i = 0; i < icon.readUInt16LE(4); i++) {
    const icoEntry = 6 + 16 * i;
    const groupEntry = 6 + 14 * i;
    assert.deepEqual(group.subarray(groupEntry, groupEntry + 12), icon.subarray(icoEntry, icoEntry + 12));
    const offset = icon.readUInt32LE(icoEntry + 12);
    const length = icon.readUInt32LE(icoEntry + 8);
    assert.deepEqual(peResource(bytes, pe, 3, group.readUInt16LE(groupEntry + 12)), icon.subarray(offset, offset + length));
  }
}

test('launcher, setup and uninstaller embed the brand icon, and installer binaries rebuild byte-for-byte', windowsOnly, async () => {
  await withSandbox(async (box) => {
    const first = buildInstallerBinaries({ rootDir, outDir: join(box.root, 'build-a') });
    const second = buildInstallerBinaries({ rootDir, outDir: join(box.root, 'build-b') });
    const native = join(box.root, 'launcher');
    buildPortableLauncher({ rootDir, outDir: native });
    assertBrandIcon(readFileSync(join(native, 'PortableLauncher.exe')));
    for (const key of ['setupStub', 'uninstaller']) {
      const a = readFileSync(first[`${key}Path`]);
      const b = readFileSync(second[`${key}Path`]);
      assert.ok(a.equals(b), `${key} changed on rebuild`);
      assert.equal(first[`${key}Sha256`], digestHex(a));
      assert.equal(second[`${key}Sha256`], digestHex(a));
      const pe = assertPe64(a);
      assert.equal(a.readUInt32LE(pe + 8), 0);
      assertBrandIcon(a);
      const manifest = peResource(a, pe, 24, 1).toString('utf8'); // RT_MANIFEST
      assert.match(manifest, /<longPathAware\b[^>]*>\s*true\s*<\/longPathAware>/u);
      assert.match(manifest, /<requestedExecutionLevel\b[^>]*\blevel=["']asInvoker["']/u);
    }
  });
});

test('assembled PE contains the original ZIP and rejects a one-byte payload change', windowsOnly, async () => {
  await withSandbox(async (box) => {
    const pkg = await makeInstaller(box, '0.1.0');
    const bytes = readFileSync(pkg.outPath);
    assertPe64(bytes);
    assert.equal(pkg.outBytes, bytes.length);
    assert.equal(pkg.outSha256, digestHex(bytes));
    const trailer = readInstallerTrailer(pkg.outPath);
    assert.deepEqual(trailer, pkg.trailer);
    const { payloadOffset, payloadLength, metadataOffset, metadataLength, uninstallerOffset, uninstallerLength } = trailer;
    assert.equal(trailer.footerVersion, 1);
    assert.ok(uninstallerOffset > 0 && uninstallerLength > 0 && uninstallerOffset + uninstallerLength <= payloadOffset);
    assert.ok(payloadOffset + payloadLength <= metadataOffset);
    assert.equal(bytes.toString('ascii', bytes.length - 56, bytes.length - 48), 'CRSETUP1');
    assert.ok(metadataLength > 0 && metadataOffset + metadataLength <= bytes.length - 56);
    assert.deepEqual(JSON.parse(bytes.toString('utf8', metadataOffset, metadataOffset + metadataLength)), pkg.metadata);
    assert.equal(trailer.metadata.publisher, publisher);
    assert.equal(trailer.metadata.payloadSha256, digestFile(pkg.zipPath));
    assert.deepEqual(bytes.subarray(payloadOffset, payloadOffset + payloadLength), readFileSync(pkg.zipPath));
    runSetup(box, pkg.outPath, '--verify-only', 'verify.log');
    assert.ok(!existsSync(box.install));
    bytes[payloadOffset + Math.floor(payloadLength / 2)] ^= 1;
    const corrupt = join(box.root, 'corrupt.exe');
    writeFileSync(corrupt, bytes);
    runSetup(box, corrupt, '--verify-only', 'corrupt-verify.log', 2);
    runSetup(box, corrupt, '--silent', 'corrupt-install.log', 2);
    const failure = JSON.parse(readFileSync(join(box.root, 'corrupt-install.log'), 'utf8'));
    assert.equal(failure.stage, '校验安装包完整性');
    assert.equal(failure.extractedFiles, 0);
    assert.match(failure.error, /SHA-256/u);
    // A blocked diagnostics directory must never replace the original failure or overwrite a file.
    const blocked = join(box.local, 'CaseRedactor-SetupLogs');
    writeFileSync(blocked, 'preserve');
    run(corrupt, ['--silent', '--dir', box.install, '--registry-subkey', box.subkey], box.env, box.root, 2);
    assert.equal(readFileSync(blocked, 'utf8'), 'preserve');
    assert.ok(!existsSync(box.install));
    assert.equal(readRegistry(box), null);
  });
});

test('setup refuses to wrap a portable ZIP missing the branded launcher', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'old-portable-'));
  try {
    const zipPath = join(dir, 'old.zip');
    const outPath = join(dir, 'setup.exe');
    const manifest = Buffer.from(JSON.stringify({ archiveRoot, appVersion: '0.1.0' }));
    await writeArchive(zipPath, [{ name: archiveRoot + '/便携清单.json', ...measureBuffer(manifest, 'deflate') }]);
    await assert.rejects(assembleInstaller({ rootDir, zipPath, outPath }), { message: 'Rebuild the portable ZIP: missing ' + launcher });
    assert.equal(existsSync(outPath), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('setup rejects both a drive root and the isolated case-data root', windowsOnly, async () => {
  await withSandbox(async (box) => {
    const { outPath } = await makeInstaller(box, '0.1.0');
    runSetup(box, outPath, '--silent', 'drive-root.log', 4, 'C:\\');
    runSetup(box, outPath, '--silent', 'case-root.log', 4, join(box.local, 'CaseRedactor'));
    assert.equal(readRegistry(box), null);
  });
});

test('setup keeps a separate path-free report per failure even after rolling back all files', windowsOnly, async () => {
  await withSandbox(async (box) => {
    const { outPath } = await makeInstaller(box, '0.2.0');
    const dir = join(box.local, 'CaseRedactor-SetupLogs');
    mkdirSync(join(box.desktop, product + '.lnk'));
    const args = ['--silent', '--no-launch', '--dir', box.install, '--desktop-dir', box.desktop,
      '--start-menu-dir', box.menu, '--registry-subkey', box.subkey];
    for (let attempt = 1; attempt <= 2; attempt++) {
      run(outPath, args, box.env, box.root, 1);
      assert.deepEqual(readdirSync(box.install), []);
      assert.ok(existsSync(dir), 'no automatic diagnostics after failed installation');
      const reports = readdirSync(dir);
      assert.equal(reports.length, attempt);
      for (const file of reports) {
        assert.match(file, /^setup-[a-f0-9]{32}\.json$/u);
        const report = JSON.parse(readFileSync(join(dir, file), 'utf8'));
        assert.deepEqual(Object.keys(report).sort(), [
          'appVersion', 'exceptionType', 'exitCode', 'extractedFiles', 'hresult', 'recovery', 'stage', 'win32Error',
        ]);
        assert.equal(report.appVersion, '0.2.0');
        assert.equal(report.stage, '创建桌面快捷方式');
        assert.equal(report.recovery, 'rolled-back');
        assert.equal(report.exitCode, 1);
        assert.equal(report.extractedFiles, 7);
        assert.equal(report.exceptionType, 'IOException');
        assert.match(report.hresult, /^0x[0-9A-F]{8}$/u);
        assert.ok(report.win32Error > 0);
      }
    }
    assert.equal(readRegistry(box), null);
  });
});

test('upgrading a recorded legacy installation migrates owned shortcuts and restores them on failure', windowsOnly, async () => {
  await withSandbox(async (box) => {
    const previousProduct = '法律文书脱敏助手'; // Original v1 install-manifest.json and shell links.
    const appDir = join(box.install, archiveRoot);
    const menu = join(box.menu, previousProduct);
    const previous = {
      schemaVersion: 1, productName: previousProduct, installDir: box.install, appDir,
      launcherExe: join(appDir, previousProduct + '.exe'), uninstallerExe: join(box.install, '卸载程序.exe'),
      desktopShortcut: join(box.desktop, previousProduct + '.lnk'), startMenuDir: menu,
      startMenuShortcut: join(menu, previousProduct + '.lnk'),
      startMenuUninstallShortcut: join(menu, '卸载 ' + previousProduct + '.lnk'),
    };
    mkdirSync(appDir, { recursive: true });
    mkdirSync(menu, { recursive: true });
    writeFileSync(previous.launcherExe, 'old launcher');
    writeFileSync(previous.uninstallerExe, 'old uninstall');
    writeFileSync(join(box.install, 'install-manifest.json'), JSON.stringify(previous));
    const unrelated = join(box.desktop, 'my-file.txt');
    writeFileSync(unrelated, 'user data');
    powershell(box, `
      ${PS_SHORTCUT_HELPER}
      $m = $env:PREVIOUS_INSTALL | ConvertFrom-Json
      foreach ($path in @($m.desktopShortcut, $m.startMenuShortcut, $m.startMenuUninstallShortcut)) {
        $target = if ($path -eq $m.startMenuUninstallShortcut) { $m.uninstallerExe } else { $m.launcherExe }
        [UnicodeShortcut]::Write($path, $target)
      }`, { PREVIOUS_INSTALL: JSON.stringify(previous) });
    const links = [previous.desktopShortcut, previous.startMenuShortcut, previous.startMenuUninstallShortcut];
    const hashes = links.map(digestFile);
    const currentDesktop = join(box.desktop, product + '.lnk');
    const { outPath } = await makeInstaller(box, '0.2.0');

    // An occupied destination fails after old links have been retired. Rollback must restore their exact bytes.
    mkdirSync(currentDesktop);
    runSetup(box, outPath, '--silent', 'blocked-upgrade.log', 1);
    const failure = JSON.parse(readFileSync(join(box.root, 'blocked-upgrade.log'), 'utf8'));
    assert.equal(failure.stage, '创建桌面快捷方式');
    assert.equal(failure.recovery, 'rolled-back');
    assert.ok(failure.win32Error > 0);
    assert.ok(failure.error.includes('Win32=' + failure.win32Error));
    assert.deepEqual(links.map(digestFile), hashes);
    assert.equal(readFileSync(previous.launcherExe, 'utf8'), 'old launcher');
    rmdirSync(currentDesktop);

    // This recorded link was repurposed by the user. Leave it alone while migrating the two app links.
    powershell(box, `
      ${PS_SHORTCUT_HELPER}
      [UnicodeShortcut]::Write($env:LINK_PATH, $env:USER_FILE)`, { LINK_PATH: previous.startMenuUninstallShortcut, USER_FILE: unrelated });
    runSetup(box, outPath, '--silent', 'legacy-upgrade.log');
    assert.equal(existsSync(previous.desktopShortcut), false);
    assert.equal(existsSync(previous.startMenuShortcut), false);
    assert.equal(readShortcut(box, previous.startMenuUninstallShortcut).target, unrelated);
    for (const link of [currentDesktop, join(box.menu, product, product + '.lnk')]) {
      assert.deepEqual(readShortcut(box, link), { target: join(appDir, launcher), workdir: appDir, icon: join(appDir, launcher) + ',0' });
    }
  });
});

async function withRunningApp(box, appDir, body) {
  const file = join(appDir, 'dummy-running.exe');
  copyFileSync(join(box.env.SystemRoot, 'System32/ping.exe'), file);
  const child = spawn(file, ['-n', '120', '127.0.0.1'], {
    cwd: box.root, env: box.env, stdio: 'ignore', windowsHide: true,
  });
  await once(child, 'spawn');
  try {
    await body();
    assert.equal(child.exitCode, null, 'installer or uninstaller stopped the application');
    assert.equal(child.signalCode, null);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  }
}

test('install, running-app protection, upgrade and self-removing uninstall preserve case data', windowsOnly, async () => {
  await withSandbox(async (box) => {
    const v1 = await makeInstaller(box, '0.1.0');
    const v2 = await makeInstaller(box, '0.2.0');
    const caseFile = join(box.local, 'CaseRedactor/workspaces/synth-case-01/manifest.json');
    mkdirSync(dirname(caseFile), { recursive: true });
    writeFileSync(caseFile, JSON.stringify({ id: 'synth-case-01', title: '合成测试数据' }));
    const caseHash = digestFile(caseFile);
    const app = join(box.install, archiveRoot);
    const exe = join(app, launcher);
    const uninstall = join(box.install, '卸载程序.exe');
    const menu = join(box.menu, product);
    const shortcuts = [
      [join(box.desktop, `${product}.lnk`), exe, app],
      [join(menu, `${product}.lnk`), exe, app],
      [join(menu, `卸载 ${product}.lnk`), uninstall, box.install],
    ];
    runSetup(box, v1.outPath, '--silent', 'install.log');
    assert.ok(deepPath.length > 220);
    assert.equal(readFileSync(join(app, deepPath), 'utf8'), 'long-path fixture');
    assert.equal(readFileSync(join(app, 'stale-v1.txt'), 'utf8'), '0.1.0');
    assert.equal(readFileSync(exe, 'utf8'), 'synthetic launcher, used only with --no-launch');
    assert.equal(JSON.parse(readFileSync(join(app, '便携清单.json'), 'utf8')).appVersion, '0.1.0');
    assert.equal(digestFile(uninstall), v1.metadata.uninstallerSha256);
    const installed = JSON.parse(readFileSync(join(box.install, 'install-manifest.json'), 'utf8').replace(/^\uFEFF/u, ''));
    assert.equal(installed.registrySubkey, box.subkey);
    for (const [file, target, workdir] of shortcuts) {
      assert.deepEqual(readShortcut(box, file), { target, workdir, icon: target + ',0' }, file);
    }
    const registry = readRegistry(box);
    const required = {
      DisplayName: product, DisplayVersion: '0.1.0', Publisher: publisher,
      InstallLocation: box.install, DisplayIcon: `${exe},0`, UninstallString: `"${uninstall}"`,
      QuietUninstallString: `"${uninstall}" --silent`, NoModify: 1, NoRepair: 1,
    };
    for (const [field, value] of Object.entries(required)) assert.equal(registry[field], value, field);
    assert.ok(Number.isInteger(registry.EstimatedSize) && registry.EstimatedSize > 0, 'EstimatedSize');
    assert.equal(digestFile(caseFile), caseHash);

    await withRunningApp(box, app, () => {
      runSetup(box, v2.outPath, '--silent', 'upgrade-running.log', 3);
      run(uninstall, ['--silent', '--log', join(box.root, 'uninstall-running.log')], box.env, box.root, 3);
      assert.equal(readRegistry(box).DisplayVersion, '0.1.0');
      assert.equal(readFileSync(join(app, 'stale-v1.txt'), 'utf8'), '0.1.0');
      assert.ok(!existsSync(join(app, 'new-v2.txt')));
      assert.equal(digestFile(caseFile), caseHash);
    });

    runSetup(box, v2.outPath, '/S', 'upgrade.log');
    assert.ok(!existsSync(join(app, 'stale-v1.txt')));
    assert.equal(readFileSync(join(app, 'new-v2.txt'), 'utf8'), '0.2.0');
    assert.equal(readRegistry(box).DisplayVersion, '0.2.0');
    assert.equal(digestFile(caseFile), caseHash);

    run(uninstall, ['--silent', '--log', join(box.root, 'uninstall.log')], box.env, box.root);
    const deadline = Date.now() + 15000;
    while (existsSync(box.install) && Date.now() < deadline) await delay(100);
    for (const path of [app, uninstall, join(box.install, 'install-manifest.json'), box.install,
      ...shortcuts.map(([file]) => file)]) {
      assert.ok(!existsSync(path), `Uninstall left ${path}`);
    }
    assert.equal(readRegistry(box), null);
    assert.equal(digestFile(caseFile), caseHash);
  });
});
