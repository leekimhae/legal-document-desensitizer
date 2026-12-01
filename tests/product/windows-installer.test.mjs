import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  assembleInstaller, buildInstallerBinaries, readInstallerTrailer,
} from '../../tools/installer/build-installer.mjs';
import { digestFile, digestHex, measureBuffer, writeArchive } from '../../tools/portable/zip-write.mjs';

const rootDir = fileURLToPath(new URL('../..', import.meta.url));
const product = '法律文书脱敏助手';
const launcher = `${product}.exe`;
const archiveRoot = 'CaseRedactor-Paddle';
const deepPath = [...Array(5).fill('nested-resources-for-testing-long-windows-paths'), '深层文件.txt'].join('/');
const testKeyRoot = 'Software\\CaseRedactorTestUninstall';
const windowsOnly = { skip: process.platform !== 'win32' };

function run(file, args, env, cwd, expected = 0) {
  const result = spawnSync(file, args, { env, cwd, windowsHide: true, encoding: 'utf8', timeout: 45000 });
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
  const root = mkdtempSync(join(tmpdir(), 'case-installer-'));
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
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:INSTALL_TEST_LINK)
    @{ target = $link.TargetPath; workdir = $link.WorkingDirectory } | ConvertTo-Json -Compress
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

// Read RT_MANIFEST / CREATEPROCESS_MANIFEST_RESOURCE_ID from the PE resource tree.
// Strings elsewhere in the binary would not affect Windows activation.
function embeddedManifest(bytes, pe) {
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
    assert.fail(`Missing PE manifest resource entry: ${id}`);
  }
  const type = resourceEntry(resources, 24, true);
  const name = resourceEntry(type, 1, true);
  const data = resourceEntry(name, null, false);
  const start = fileOffset(bytes.readUInt32LE(data));
  return bytes.toString('utf8', start, start + bytes.readUInt32LE(data + 4));
}

test('setup and uninstaller rebuild byte-for-byte with pinned timestamps and active manifests', windowsOnly, async () => {
  await withSandbox(async (box) => {
    const first = buildInstallerBinaries({ rootDir, outDir: join(box.root, 'build-a') });
    const second = buildInstallerBinaries({ rootDir, outDir: join(box.root, 'build-b') });
    for (const key of ['setupStub', 'uninstaller']) {
      const a = readFileSync(first[`${key}Path`]);
      const b = readFileSync(second[`${key}Path`]);
      assert.ok(a.equals(b), `${key} changed on rebuild`);
      assert.equal(first[`${key}Sha256`], digestHex(a));
      assert.equal(second[`${key}Sha256`], digestHex(a));
      const pe = assertPe64(a);
      assert.equal(a.readUInt32LE(pe + 8), 0);
      const manifest = embeddedManifest(a, pe);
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
    assert.equal(trailer.metadata.payloadSha256, digestFile(pkg.zipPath));
    assert.deepEqual(bytes.subarray(payloadOffset, payloadOffset + payloadLength), readFileSync(pkg.zipPath));
    runSetup(box, pkg.outPath, '--verify-only', 'verify.log');
    assert.ok(!existsSync(box.install));
    bytes[payloadOffset + Math.floor(payloadLength / 2)] ^= 1;
    const corrupt = join(box.root, 'corrupt.exe');
    writeFileSync(corrupt, bytes);
    runSetup(box, corrupt, '--verify-only', 'corrupt-verify.log', 2);
    runSetup(box, corrupt, '--silent', 'corrupt-install.log', 2);
    assert.ok(!existsSync(box.install));
    assert.equal(readRegistry(box), null);
  });
});

test('setup rejects both a drive root and the isolated case-data root', windowsOnly, async () => {
  await withSandbox(async (box) => {
    const { outPath } = await makeInstaller(box, '0.1.0');
    runSetup(box, outPath, '--silent', 'drive-root.log', 4, 'C:\\');
    runSetup(box, outPath, '--silent', 'case-root.log', 4, join(box.local, 'CaseRedactor'));
    assert.equal(readRegistry(box), null);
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
      assert.deepEqual(readShortcut(box, file), { target, workdir }, file);
    }
    const registry = readRegistry(box);
    const required = {
      DisplayName: product, DisplayVersion: '0.1.0', Publisher: v1.metadata.publisher,
      InstallLocation: box.install, DisplayIcon: `${exe},0`, UninstallString: `"${uninstall}"`,
      QuietUninstallString: `"${uninstall}" --silent`, NoModify: 1, NoRepair: 1,
    };
    assert.ok(typeof registry.Publisher === 'string' && registry.Publisher.trim());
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
