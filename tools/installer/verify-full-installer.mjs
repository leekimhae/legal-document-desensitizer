// node tools/installer/verify-full-installer.mjs --sha256 <expected full ZIP digest> --report new-report.json [--installer Setup.exe --zip portable.zip]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, realpathSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { appInfo } from '../portable/build-portable.mjs';
import { PRODUCT_NAME as product } from '../portable/profile.mjs';
import { readCentralDirectory } from '../portable/zip-read.mjs';
import { digestFile } from '../portable/zip-write.mjs';
import { PS_SHORTCUT_HELPER } from './shortcut-io.mjs';
import { DEFAULT_OUT_DIR, DEFAULT_SOURCE_ZIP, readInstallerTrailer } from './build-installer.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const recognition = join(repo, 'artifacts/T04.4/task3-ui/recognition.png');
const defaultInstaller = join(repo, DEFAULT_OUT_DIR, product + '-' + appInfo().version + '-Windows-x64-Setup.exe');
const selfCheckMarker = 'T09.3-SELF-CHECK ';

function assertPath(actual, expected) {
  assert.ok(typeof actual === 'string' && isAbsolute(actual), 'Expected absolute path: ' + actual);
  assert.equal(resolve(actual).toLowerCase(), resolve(expected).toLowerCase(), expected);
}

async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function jsonFile(path) {
  return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/u, ''));
}

async function isolate(root) {
  const profile = join(root, '用户');
  const systemRoot = process.env.SystemRoot;
  assert.ok(systemRoot && isAbsolute(systemRoot), 'SystemRoot is required');
  const system32 = join(systemRoot, 'System32');
  const env = {
    SystemRoot: systemRoot, WINDIR: systemRoot, SystemDrive: process.env.SystemDrive,
    ComSpec: join(system32, 'cmd.exe'),
    PATH: [system32, systemRoot, join(system32, 'Wbem'), join(system32, 'WindowsPowerShell/v1.0')].join(';'),
    USERPROFILE: profile, APPDATA: join(profile, 'AppData/Roaming'), LOCALAPPDATA: join(profile, 'AppData/Local'),
    TEMP: join(root, 'tmp'), TMP: join(root, 'tmp'),
  };
  for (const path of [env.APPDATA, env.LOCALAPPDATA, env.TEMP]) await mkdir(path, { recursive: true });
  return env;
}

function powershell(env, script, variables = {}) {
  const code = "$ErrorActionPreference='Stop'\n[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)\n" + script;
  return execFileSync(join(env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')],
    { cwd: env.TEMP, env: { ...env, ...variables }, encoding: 'utf8', windowsHide: true, timeout: 90_000 }).trim();
}

function readRegistry(env, key) {
  const output = powershell(env, `$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($env:VERIFY_KEY)
if ($null -eq $key) { 'null'; return }
try {
  $result = [ordered]@{}
  foreach ($name in $key.GetValueNames()) { $result[$name] = $key.GetValue($name) }
  ConvertTo-Json -Compress -InputObject $result
} finally { $key.Dispose() }`, { VERIFY_KEY: key });
  return JSON.parse(output);
}

async function readShortcut(env, path) {
  assert.ok((await lstat(path)).isFile(), 'Missing shortcut: ' + path);
  const output = powershell(env, `${PS_SHORTCUT_HELPER}
$v = [UnicodeShortcut]::Read($env:VERIFY_LINK)
@{ target = $v[0]; workingDirectory = $v[1]; icon = $v[2] } | ConvertTo-Json -Compress`,
  { VERIFY_LINK: path });
  return { path, ...JSON.parse(output) };
}

// Record launch failures as well as nonzero exits. Kill only this command's tree on timeout.
async function run(report, step, exe, args, cwd, env, timeout = 600_000) {
  const record = { step, exe, args, cwd, startedAt: new Date().toISOString() };
  report.commands.push(record);
  const child = spawn(exe, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  record.pid = child.pid;
  for (const stream of ['stdout', 'stderr']) {
    record[stream] = '';
    child[stream].setEncoding('utf8').on('data', (text) => {
      record[stream] = (record[stream] + text).slice(-65536);
    });
  }
  const timer = setTimeout(() => {
    record.timedOut = true;
    try {
      execFileSync(join(env.SystemRoot, 'System32/taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'],
        { cwd, env, windowsHide: true, timeout: 15_000, stdio: 'ignore' });
    } catch (error) {
      record.killError = error.message;
      child.kill();
    }
  }, timeout);
  try {
    await new Promise((done, fail) => {
      child.once('error', fail);
      child.once('close', (code, signal) => {
        Object.assign(record, { exitCode: code, signal, finishedAt: new Date().toISOString() });
        done();
      });
    });
    assert.ok(!record.timedOut, step + ' timed out');
    assert.equal(record.exitCode, 0, step + ' exit code (see report commands)');
    return record;
  } finally {
    clearTimeout(timer);
  }
}

function verifyRegistry(record, installDir, launcher, uninstaller, appVersion) {
  assert.ok(record, 'HKCU test registration is missing');
  assert.equal(record.DisplayName, product);
  assert.equal(record.DisplayVersion, appVersion);
  assert.ok(typeof record.Publisher === 'string' && record.Publisher.trim().length > 0);
  assertPath(record.InstallLocation, installDir);
  assertPath(record.DisplayIcon.replace(/,0$/u, '').replace(/^"|"$/gu, ''), launcher);
  assert.ok([uninstaller, '"' + uninstaller + '"'].includes(record.UninstallString));
  assert.ok(['"' + uninstaller + '"', uninstaller].some((path) =>
    [path + ' --silent', path + ' /S'].includes(record.QuietUninstallString)));
  assert.ok(Number.isInteger(record.EstimatedSize) && record.EstimatedSize > 0);
  assert.equal(record.NoModify, 1);
  assert.equal(record.NoRepair, 1);
}

function verifySelfCheck(output) {
  const lines = output.split(/\r?\n/u).filter((line) => line.startsWith(selfCheckMarker));
  assert.equal(lines.length, 1, 'Expected one self-check JSON record');
  const check = JSON.parse(lines[0].slice(selfCheckMarker.length));
  assert.equal(check.conclusion, 'PORTABLE-SELF-CHECK-OK');
  assert.deepEqual(check.problems, []);
  assert.equal(check.counts.missingEntries, 0);
  assert.equal(check.counts.mismatchedEntries, 0);
  assert.match(check.runtime.electron.version, /^v?44\.1\.1$/u);
  assert.match(check.runtime.python.version, /^(?:Python )?3\.12\.10$/u);
  for (const runtime of [check.runtime.python, check.runtime.electron]) {
    assert.equal(runtime.status, 0);
    assert.equal(runtime.insideRoot, true);
  }
  assert.equal(check.engine.status, 0);
  assert.equal(check.engine.report.findingCount, 1);
  assert.equal(check.engine.report.verifiedCount, 1);
  assert.deepEqual(check.engine.report.categoriesFound, ['email']);
  return check;
}

// The installed launcher detaches Electron and discards its stdio. Observe the
// child it actually selects. The production process gets no Node preload.
const smokeObserver = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { syncBuiltinESMExports } = require('node:module');
const root = process.env.VERIFY_APP;
const same = (a, b) => typeof a === 'string' && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
if (process.env.ELECTRON_RUN_AS_NODE === '1' && same(process.argv[1], path.join(root, 'tools/portable-start.mjs'))) {
  const spawn = cp.spawn;
  cp.spawn = function observe(exe, args, options) {
    if (!same(exe, path.join(root, 'runtime/electron/electron.exe')) ||
        args.length !== 1 || !same(args[0], root) || !same(options.cwd, root)) {
      return spawn(exe, args, options);
    }
    const stdout = fs.openSync(process.env.VERIFY_STDOUT, 'wx');
    const stderr = fs.openSync(process.env.VERIFY_STDERR, 'wx');
    const env = Object.fromEntries(Object.entries(options.env).filter(([key]) =>
      key.toUpperCase() !== 'NODE_OPTIONS' && !key.toUpperCase().startsWith('VERIFY_')));
    const actualArgs = [...args, '--user-data-dir=' + process.env.VERIFY_PROFILE];
    let child;
    try {
      child = spawn(exe, actualArgs, { ...options, env, stdio: ['ignore', stdout, stderr] });
    } finally {
      fs.closeSync(stdout);
      fs.closeSync(stderr);
    }
    const record = { pid: child.pid, exe, launchArgs: args, actualArgs, cwd: options.cwd };
    // The launcher calls unref(). Keep the observer alive until the real child exits.
    const keepAlive = setInterval(() => {}, 30000);
    child.once('error', (error) => { record.error = error.message; });
    child.once('close', (code, signal) => {
      clearInterval(keepAlive);
      fs.writeFileSync(process.env.VERIFY_EXIT, JSON.stringify({ ...record, code, signal }), { flag: 'wx' });
    });
    return child;
  };
  syncBuiltinESMExports();
}
`;

async function verifyProduction(report, root, entry, appDir, env) {
  const hook = join(root, 'observe-launch.cjs');
  const childEnv = {
    ...env, T011_SMOKE: '1', NODE_OPTIONS: '--require="' + hook.replaceAll('\\', '/') + '"',
    VERIFY_APP: appDir, VERIFY_PROFILE: join(root, 'Electron 用户数据'),
    VERIFY_STDOUT: join(root, 'electron.stdout'), VERIFY_STDERR: join(root, 'electron.stderr'),
    VERIFY_EXIT: join(root, 'electron-exit.json'),
  };
  await writeFile(hook, smokeObserver, { flag: 'wx' });
  const smoke = report.production = {
    entry: entry.target, observation: 'Launcher preload captures the detached child stdout, stderr and close event. '
      + 'The child receives an isolated --user-data-dir and no preload.',
  };
  try {
    await run(report, 'production launcher', entry.target, [], entry.workingDirectory, childEnv, 120_000);
  } finally {
    if (await exists(childEnv.VERIFY_STDOUT)) smoke.stdout = await readFile(childEnv.VERIFY_STDOUT, 'utf8');
    if (await exists(childEnv.VERIFY_STDERR)) smoke.stderr = await readFile(childEnv.VERIFY_STDERR, 'utf8');
    if (await exists(childEnv.VERIFY_EXIT)) smoke.child = await jsonFile(childEnv.VERIFY_EXIT);
  }
  assert.ok(smoke.child, 'Missing exit evidence from the Electron process started by the launcher');
  assertPath(smoke.child.exe, join(appDir, 'runtime/electron/electron.exe'));
  assert.deepEqual(smoke.child.launchArgs, [appDir]);
  assert.equal(smoke.child.code, 0, 'Production Electron exit');
  assert.equal(smoke.child.signal, null);
  const events = smoke.stdout.split(/\r?\n/u).filter((line) => line.trim().startsWith('{'))
    .map((line) => JSON.parse(line)).filter((event) => event.event === 't01.1-ready');
  assert.deepEqual(events, [{ event: 't01.1-ready', mode: 'production' }]);
  smoke.ready = events[0];
}

async function verifyInstallation(report, installer, root, key, env) {
  const installDir = join(root, '安装验收测试', '程序');
  const appDir = join(installDir, 'CaseRedactor-Paddle');
  const launcher = join(appDir, product + '.exe');
  const uninstaller = join(installDir, '卸载程序.exe');
  const desktop = join(root, '桌面');
  const startMenu = join(root, '开始菜单');
  const links = [join(desktop, product + '.lnk'), join(startMenu, product, product + '.lnk'),
    join(startMenu, product, '卸载 ' + product + '.lnk')];
  const scopedArgs = ['--dir', installDir, '--desktop-dir', desktop, '--start-menu-dir', startMenu,
    '--registry-subkey', key, '--no-launch'];
  const installArgs = ['--silent', '--desktop-shortcut', '--start-menu', ...scopedArgs];
  const probe = join(env.LOCALAPPDATA, 'CaseRedactor/workspaces/synth-case-01/manifest.json');
  report.isolation = { root, env, installDir, desktop, startMenu, registrySubkey: key, syntheticCase: probe };
  await mkdir(desktop);
  await mkdir(startMenu);

  async function runLogged(step, exe, args) {
    const log = join(root, step + '.json');
    try {
      await run(report, step, exe, [...args, '--log', log], root, env);
    } finally {
      if (await exists(log)) report.nativeLogs[step] = await jsonFile(log);
    }
    assert.ok(report.nativeLogs[step], step + ' did not write its JSON log');
    return report.nativeLogs[step];
  }

  const verified = await runLogged('verify', installer, ['--verify-only', ...scopedArgs]);
  assert.equal(verified.payloadSha256, report.protectedInputs.sourceZip.before, 'Verified Setup payload');
  await mkdir(dirname(probe), { recursive: true });
  await writeFile(probe, JSON.stringify({ id: 'synth-case-01', synthetic: true }) + '\n', { flag: 'wx' });
  report.syntheticCaseHashes = { before: digestFile(probe) };
  function checkCase(step) {
    const hash = digestFile(probe);
    report.syntheticCaseHashes[step] = hash;
    assert.equal(hash, report.syntheticCaseHashes.before, 'Synthetic case changed at ' + step);
  }

  const installed = await runLogged('install', installer, installArgs);
  assert.equal(installed.extractedFiles, report.protectedInputs.sourceZip.entries, 'Extracted portable files');
  for (const path of [launcher, uninstaller, join(appDir, 'desktop/assets/app-icon.png'), join(appDir, 'desktop/assets/app-icon.ico'),
    join(appDir, '便携清单.json'), join(installDir, 'install-manifest.json')]) {
    assert.ok((await lstat(path)).isFile(), path);
  }
  const portable = await jsonFile(join(appDir, '便携清单.json'));
  assert.equal(portable.product, product);
  assert.equal(portable.profile, 'full');
  assert.equal(portable.appVersion, report.installer.trailer.metadata.appVersion);
  report.shortcuts = [];
  for (const [i, path] of links.entries()) {
    const link = await readShortcut(env, path);
    report.shortcuts.push(link);
    assertPath(link.target, i === 2 ? uninstaller : launcher);
    assertPath(link.icon.replace(/,\s*0$/u, ''), link.target);
    assertPath(link.workingDirectory, i === 2 ? installDir : appDir);
  }
  report.registry = readRegistry(env, key);
  verifyRegistry(report.registry, installDir, launcher, uninstaller, report.installer.trailer.metadata.appVersion);
  checkCase('installed');

  const entry = report.shortcuts[1];
  const self = await run(report, 'self-check', join(appDir, 'runtime/electron/electron.exe'),
    [join(appDir, 'tools/portable-start.mjs'), '--self-check'],
    entry.workingDirectory, { ...env, ELECTRON_RUN_AS_NODE: '1' });
  report.selfCheck = verifySelfCheck(self.stdout);
  await verifyProduction(report, root, entry, appDir, env);

  const upgraded = await runLogged('upgrade', installer, installArgs);
  assert.equal(upgraded.upgraded, true, 'Same-directory upgrade');
  checkCase('upgraded');
  const manifest = await jsonFile(join(installDir, 'install-manifest.json'));
  assert.equal(manifest.registrySubkey, key);
  for (const [field, expected] of Object.entries({
    installDir, appDir, launcherExe: launcher, uninstallerExe: uninstaller,
    desktopShortcut: links[0], startMenuDir: dirname(links[1]), startMenuShortcut: links[1],
    startMenuUninstallShortcut: links[2],
  })) assertPath(manifest[field], expected);
  await runLogged('uninstall', uninstaller, ['--silent']);
  const started = Date.now();
  while (await exists(installDir)) {
    if (Date.now() - started >= 45_000) break;
    await delay(100);
  }
  report.afterUninstall = {
    waitMs: Date.now() - started, installDirExists: await exists(installDir),
    shortcutExists: await Promise.all(links.map(exists)), registry: readRegistry(env, key),
  };
  checkCase('uninstalled');
  assert.equal(report.afterUninstall.installDirExists, false, 'Asynchronous uninstall directory removal');
  assert.deepEqual(report.afterUninstall.shortcutExists, [false, false, false]);
  assert.equal(report.afterUninstall.registry, null, 'Uninstaller must remove its HKCU key');
}

async function inspectPayload(installer, report) {
  const trailer = readInstallerTrailer(installer);
  report.installer.sha256 = digestFile(installer);
  report.installer.trailer = trailer;
  const source = report.protectedInputs.sourceZip;
  assert.equal(trailer.metadata.payloadSha256, source.before);
  assert.equal(trailer.metadata.productName, product);
  assert.equal(trailer.metadata.payloadEntries, source.entries);
  const hash = createHash('sha256');
  const end = trailer.payloadOffset + trailer.payloadLength - 1;
  for await (const chunk of createReadStream(installer, { start: trailer.payloadOffset, end })) hash.update(chunk);
  report.installer.embeddedPayloadSha256 = hash.digest('hex');
  assert.equal(report.installer.embeddedPayloadSha256, source.before, 'Embedded portable ZIP bytes');
}

async function main() {
  const { values } = parseArgs({ options: {
    installer: { type: 'string' }, zip: { type: 'string' }, sha256: { type: 'string' }, report: { type: 'string' },
  } });
  assert.ok(values.report, 'Pass --report <new JSON evidence path>');
  assert.match(values.sha256 ?? '', /^[\da-f]{64}$/iu, 'Pass --sha256 <expected full portable ZIP SHA-256>');
  const installer = resolve(values.installer ?? defaultInstaller);
  const sourceZip = resolve(values.zip ?? join(repo, DEFAULT_SOURCE_ZIP));
  const reportPath = resolve(values.report);
  const protectedFiles = { sourceZip, recognition };
  for (const input of [installer, ...Object.values(protectedFiles)]) {
    assert.notEqual(reportPath.toLowerCase(), resolve(input).toLowerCase(), 'Report would replace an input');
  }
  await mkdir(dirname(reportPath), { recursive: true });
  // An exclusive handle prevents report writes through an existing symlink or hard link to any input.
  const output = await open(reportPath, 'wx');
  const report = {
    startedAt: new Date().toISOString(), installer: { path: installer }, protectedInputs: {},
    nativeLogs: {}, commands: [], cleanup: {}, errors: [],
  };
  const key = 'Software\\CaseRedactorTestUninstall\\' + randomUUID();
  let root;
  let env;
  let ownsKey = false;
  function recordError(stage, error) {
    report.errors.push({ stage, message: error.message, code: error.code });
  }
  try {
    assert.equal(process.platform, 'win32', 'Full installer acceptance requires Windows');
    for (const [name, path] of Object.entries(protectedFiles)) {
      report.protectedInputs[name] = { path, before: digestFile(path) };
    }
    report.protectedInputs.sourceZip.expected = values.sha256.toLowerCase();
    assert.equal(report.protectedInputs.sourceZip.before, report.protectedInputs.sourceZip.expected, 'Pinned full portable ZIP bytes');
    report.protectedInputs.sourceZip.entries = readCentralDirectory(sourceZip).filter(entry => !entry.name.endsWith('/')).length;
    await inspectPayload(installer, report);
    root = realpathSync.native(await mkdtemp(join(resolve(tmpdir()), 'cr-installer-')));
    env = await isolate(root);
    assert.equal(readRegistry(env, key), null, 'Expected fresh HKCU test subkey');
    ownsKey = true;
    await verifyInstallation(report, installer, root, key, env);
  } catch (error) {
    recordError('acceptance', error);
  } finally {
    if (ownsKey) {
      try {
        powershell(env, '[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($env:VERIFY_KEY, $false)',
          { VERIFY_KEY: key });
        report.cleanup.testRegistryRemoved = readRegistry(env, key) === null;
        assert.ok(report.cleanup.testRegistryRemoved, key);
      } catch (error) {
        recordError('registry cleanup', error);
      }
    }
    if (root) {
      try {
        assertPath(dirname(root), realpathSync.native(resolve(tmpdir())));
        await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
        report.cleanup.tempDirectoryRemoved = !await exists(root);
        assert.ok(report.cleanup.tempDirectoryRemoved, root);
      } catch (error) {
        recordError('temporary directory cleanup', error);
      }
    }
    for (const [name, path] of Object.entries(protectedFiles)) {
      try {
        const item = report.protectedInputs[name] ??= { path };
        item.after = digestFile(path);
        item.unchanged = item.before === item.after;
        assert.ok(item.unchanged, name + ' before/after hash mismatch or missing baseline');
      } catch (error) {
        recordError('protected input ' + name, error);
      }
    }
    report.passed = report.errors.length === 0;
    report.finishedAt = new Date().toISOString();
    try {
      await output.writeFile(JSON.stringify(report, null, 2) + '\n');
    } finally {
      await output.close();
    }
  }
  console.log(JSON.stringify({ passed: report.passed, reportPath, errors: report.errors }));
  if (!report.passed) process.exitCode = 1;
}

await main();
