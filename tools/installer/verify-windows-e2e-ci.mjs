import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, realpathSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { registerHooks } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { digestFile } from '../portable/zip-write.mjs';
import { readInstallerTrailer } from './build-installer.mjs';
import { PS_SHORTCUT_HELPER } from './shortcut-io.mjs';

const product = '材料脱敏助手';
const publisher = '金桥百信（深圳）律师事务所 李金海';
export function checkReleasePayload(metadata, tag, entries) {
  assert.match(tag, /^v[0-9]+\.[0-9]+\.[0-9]+-windows$/u, '需要 Windows 发布标签');
  assert.equal(tag, 'v' + metadata.appVersion + '-windows', '安装包内版本与发布标签不符');
  assert.match(entries, /^[1-9][0-9]{0,9}$/u, '需要构建验收记录中的文件数');
  assert.equal(metadata.payloadEntries, Number(entries), '载荷文件数与构建验收记录不符');
  return Number(entries);
}
const stageNames = [
  '安装包摘要、PE64 结构与署名', '静默安装、快捷方式、注册表、自检与生产启动建案',
  '离线 OCR、四类敏感信息复核、导出与步骤 05 Word 复敏', '取消封印、双次确认与同口令重开',
  '覆盖升级、卸载保留数据与重装重开原案',
];
const statusZh = { passed: '通过', failed: '失败', blocked: '受阻' };

async function exists(file) {
  try { await fs.lstat(file); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

function samePath(actual, expected) {
  assert.ok(typeof actual === 'string' && path.isAbsolute(actual), '缺少绝对路径');
  assert.equal(path.resolve(actual).toLowerCase(), path.resolve(expected).toLowerCase(), '入口或安装路径不符');
}

async function readJson(file) {
  return JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/u, ''));
}

// Read bounded header ranges even for a multi-gigabyte self-extracting EXE.
async function inspectPe64(file) {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    async function read(offset, length) {
      assert.ok(offset >= 0 && offset + length <= size, 'PE 文件截断');
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      assert.equal(bytesRead, length);
      return buffer;
    }
    const dos = await read(0, 64);
    assert.equal(dos.toString('ascii', 0, 2), 'MZ', '无 DOS 文件头');
    const offset = dos.readUInt32LE(60);
    assert.ok(offset >= 64);
    const pe = await read(offset, 26);
    assert.equal(pe.toString('latin1', 0, 4), 'PE\0\0', '无 PE 签名');
    assert.equal(pe.readUInt16LE(4), 0x8664, '需要 AMD64');
    assert.equal(pe.readUInt16LE(24), 0x20b, '需要 PE32+');
    const sections = pe.readUInt16LE(6);
    const optionalSize = pe.readUInt16LE(20);
    assert.ok(sections > 0 && sections <= 96 && optionalSize >= 112 && (pe.readUInt16LE(22) & 2), 'PE 结构无效');
    const table = await read(offset + 24 + optionalSize, sections * 40);
    for (let i = 0; i < table.length; i += 40) {
      assert.ok(table.readUInt32LE(i + 20) + table.readUInt32LE(i + 16) <= size, 'PE 节越界');
    }
    return { machine: 'AMD64', format: 'PE32+', sections, bytes: size };
  } finally { await handle.close(); }
}

function isolatedPaths(scratch) {
  const systemRoot = process.env.SystemRoot;
  assert.ok(systemRoot && path.isAbsolute(systemRoot), '缺少 SystemRoot');
  const system32 = path.join(systemRoot, 'System32');
  const profile = path.join(scratch, '用户');
  const local = path.join(profile, 'AppData/Local');
  const temp = path.join(scratch, 'tmp');
  const env = {
    SystemRoot: systemRoot, WINDIR: systemRoot, SystemDrive: process.env.SystemDrive,
    ComSpec: path.join(system32, 'cmd.exe'), USERPROFILE: profile, LOCALAPPDATA: local,
    APPDATA: path.join(profile, 'AppData/Roaming'), TEMP: temp, TMP: temp,
    PATH: [system32, systemRoot, path.join(system32, 'Wbem'), path.join(system32, 'WindowsPowerShell/v1.0')].join(';'),
  };
  const installDir = path.join(scratch, '安装');
  const appRoot = path.join(installDir, 'CaseRedactor-Paddle');
  const desktop = path.join(scratch, '桌面');
  const startMenu = path.join(scratch, '开始菜单');
  const links = [path.join(desktop, product + '.lnk'), path.join(startMenu, product, product + '.lnk'),
    path.join(startMenu, product, '卸载 ' + product + '.lnk')];
  const key = 'Software\\CaseRedactorTestUninstall\\' + randomUUID();
  return { scratch, env, desktop, startMenu, links, key, installDir, appRoot,
    workspaceRoot: path.join(local, 'CaseRedactor/workspaces'),
    uninstaller: path.join(installDir, '卸载程序.exe'), launcher: path.join(appRoot, product + '.exe'),
    electron: path.join(appRoot, 'runtime/electron/electron.exe'),
    scope: ['--dir', installDir, '--desktop-dir', desktop, '--start-menu-dir', startMenu, '--registry-subkey', key],
  };
}

function powershell(ctx, script, variables = {}) {
  const code = "$ErrorActionPreference='Stop'\n[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)\n" + script;
  return execFileSync(path.join(ctx.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')],
    { cwd: ctx.scratch, env: { ...ctx.env, ...variables }, encoding: 'utf8', windowsHide: true,
      timeout: 90_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function registry(ctx) {
  return JSON.parse(powershell(ctx, `$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($env:E2E_KEY)
if ($null -eq $key) { 'null'; return }
try {
  @{DisplayName=$key.GetValue('DisplayName');Publisher=$key.GetValue('Publisher');InstallLocation=$key.GetValue('InstallLocation')} | ConvertTo-Json -Compress
} finally { $key.Dispose() }`, { E2E_KEY: ctx.key }));
}

function readLinks(ctx) {
  const links = JSON.parse(powershell(ctx, PS_SHORTCUT_HELPER + `
$links = foreach ($p in (ConvertFrom-Json -InputObject $env:E2E_LINKS)) {
  $v = [UnicodeShortcut]::Read($p)
  @{path=$p;target=$v[0];workingDirectory=$v[1];icon=$v[2]}
}
ConvertTo-Json -InputObject @($links) -Compress`, { E2E_LINKS: JSON.stringify(ctx.links) }));
  assert.equal(links.length, 3);
  for (const [i, link] of links.entries()) {
    samePath(link.path, ctx.links[i]);
    samePath(link.target, i === 2 ? ctx.uninstaller : ctx.launcher);
    samePath(link.workingDirectory, i === 2 ? ctx.installDir : ctx.appRoot);
    assert.match(link.icon, /,\s*0$/u, '快捷方式图标索引不符');
    samePath(link.icon.replace(/,\s*0$/u, ''), link.target);
  }
  return links;
}

async function runCommand(ctx, label, exe, args, options = {}) {
  const env = { ...ctx.env, ...options.env };
  const child = spawn(exe, args, { cwd: options.cwd ?? ctx.scratch, env,
    windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let stdout = '';
  child.stdout.setEncoding('utf8').on('data', data => { stdout = (stdout + data).slice(-262144); });
  let expired = false;
  const timeout = setTimeout(() => {
    expired = true;
    if (!child.pid) return;
    try {
      execFileSync(path.join(env.SystemRoot, 'System32/taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'],
        { windowsHide: true, stdio: 'ignore', timeout: 15_000 });
    } catch { child.kill(); }
  }, options.timeout ?? 300_000);
  try {
    const code = await new Promise((done, fail) => { child.once('error', fail); child.once('close', done); });
    assert.ok(!expired, label + ' 超时');
    assert.equal(code, 0, label + ' 退出码 ' + code);
    return stdout;
  } finally { clearTimeout(timeout); }
}

async function runNative(ctx, label, exe, args, evidence) {
  const log = path.join(ctx.scratch, label + '.json');
  let result;
  try { await runCommand(ctx, label, exe, [...args, '--log', log]); }
  finally {
    if (await exists(log)) {
      result = await readJson(log);
      evidence(label, result);
    }
  }
  assert.equal(result?.ok, true, label + ' 缺少成功收据');
  assert.equal(result.exitCode, 0);
  return result;
}

function install(ctx, label, evidence) {
  return runNative(ctx, label, ctx.installer,
    ['--silent', '--desktop-shortcut', '--start-menu', '--no-launch', ...ctx.scope], evidence);
}

async function selfCheck(ctx, evidence) {
  const marker = 'T09.3-SELF-CHECK ';
  const output = await runCommand(ctx, '包内自检', ctx.electron, [path.join(ctx.appRoot, 'tools/portable-start.mjs'), '--self-check'],
    { env: { ELECTRON_RUN_AS_NODE: '1' }, cwd: ctx.appRoot });
  const records = output.split(/\r?\n/u).filter(line => line.startsWith(marker));
  assert.equal(records.length, 1, '缺少唯一自检收据');
  const check = JSON.parse(records[0].slice(marker.length));
  evidence('包内自检', check);
  assert.equal(check.conclusion, 'PORTABLE-SELF-CHECK-OK');
  assert.deepEqual(check.problems, []);
  assert.equal(check.counts.missingEntries, 0);
  assert.equal(check.counts.mismatchedEntries, 0);
  for (const runtime of [check.runtime.electron, check.runtime.python]) {
    assert.equal(runtime.insideRoot, true);
    assert.equal(runtime.status, 0);
  }
  assert.match(check.runtime.electron.version, /^v?44\.1\.1$/u);
  assert.match(check.runtime.python.version, /^(?:Python )?3\.12\.10$/u);
  assert.equal(check.engine.status, 0);
  assert.equal(check.engine.report.ruleSetVersion, 'sensitive-rules-v5');
  assert.deepEqual(check.engine.report.categoriesFound, ['email']);
  assert.equal(check.engine.report.findingCount, 1);
  assert.equal(check.engine.report.verifiedCount, 1);
}

// The normal launcher detaches Electron with ignored stdio. Observe that one
// spawn in portable-start.mjs and keep its stdout/exit status. The production
// child receives its normal arguments, an isolated profile, and no preload.
const launcherObserver = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { syncBuiltinESMExports } = require('node:module');
const root = process.env.E2E_APP;
const same = (a,b) => typeof a === 'string' && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
if (process.env.ELECTRON_RUN_AS_NODE === '1' && same(process.argv[1], path.join(root, 'tools/portable-start.mjs'))) {
  const spawn = cp.spawn;
  cp.spawn = (exe, args, options) => {
    if (!same(exe, path.join(root, 'runtime/electron/electron.exe')) || args.length !== 1 ||
        !same(args[0], root) || !same(options.cwd, root)) return spawn(exe, args, options);
    const env = Object.fromEntries(Object.entries(options.env).filter(([k]) =>
      k.toUpperCase() !== 'NODE_OPTIONS' && !k.toUpperCase().startsWith('E2E_')));
    const stdout = fs.openSync(process.env.E2E_STDOUT, 'wx');
    let child;
    try {
      child = spawn(exe, [...args, '--user-data-dir=' + process.env.E2E_PROFILE],
        { ...options, env, stdio: ['ignore', stdout, 'ignore'] });
    } finally { fs.closeSync(stdout); }
    const keepAlive = setInterval(() => {}, 30_000);
    child.once('close', (code, signal) => {
      clearInterval(keepAlive);
      fs.writeFileSync(process.env.E2E_EXIT, JSON.stringify({ pid: child.pid, exe, args, code, signal }), { flag: 'wx' });
    });
    return child;
  };
  syncBuiltinESMExports();
}`;

async function productionSmoke(ctx, link, evidence) {
  const hook = path.join(ctx.scratch, 'observe.cjs');
  const output = path.join(ctx.scratch, 'production.stdout');
  const exit = path.join(ctx.scratch, 'production-exit.json');
  await fs.writeFile(hook, launcherObserver, { flag: 'wx' });
  await runCommand(ctx, '开始菜单生产启动', link.target, [], { cwd: link.workingDirectory, timeout: 120_000,
    env: { T011_SMOKE: '1', NODE_OPTIONS: '--require="' + hook.replaceAll('\\', '/') + '"', E2E_APP: ctx.appRoot,
      E2E_STDOUT: output, E2E_EXIT: exit, E2E_PROFILE: path.join(ctx.scratch, 'Electron 用户数据') } });
  const child = await readJson(exit);
  samePath(child.exe, ctx.electron);
  assert.deepEqual(child.args, [ctx.appRoot]);
  assert.equal(child.code, 0);
  assert.equal(child.signal, null);
  const ready = (await fs.readFile(output, 'utf8')).split(/\r?\n/u).filter(line => line.trim().startsWith('{'))
    .map(line => JSON.parse(line)).filter(event => event.event === 't01.1-ready');
  evidence('生产启动', { entry: link.target, child, ready });
  assert.deepEqual(ready, [{ event: 't01.1-ready', mode: 'production' }]);
}

async function treeDigest(root) {
  const records = [];
  async function visit(relative) {
    for (const name of (await fs.readdir(path.join(root, relative))).sort()) {
      const member = path.posix.join(relative, name);
      const filename = path.join(root, member);
      const stat = await fs.lstat(filename);
      if (stat.isDirectory() && !stat.isSymbolicLink()) {
        records.push(['directory', member]);
        await visit(member);
      } else {
        assert.ok(stat.isFile() && !stat.isSymbolicLink(), '工作区包含无法安全读取的条目');
        records.push(['file', member, stat.size, digestFile(filename)]);
      }
    }
  }
  await visit('');
  assert.ok(records.length > 0, '工作区目录为空');
  return { entries: records.length, sha256: createHash('sha256').update(JSON.stringify(records)).digest('hex') };
}

async function verifyLifecycle(ctx, evidence) {
  const snapshot = await runInstalledBusiness('snapshot', ctx, evidence);
  assert.equal(snapshot.workspaceId, ctx.workspaceId);
  assert.ok(Number.isSafeInteger(snapshot.materialCount) && snapshot.materialCount > 0, '原案没有可核对的材料');
  assert.match(snapshot.reviewSha256 ?? '', /^[a-f0-9]{64}$/u, '原案缺少已提交的复核快照摘要');
  evidence('卸载前案件', snapshot);
  const original = await treeDigest(ctx.workspaceRoot);
  evidence('工作区原始目录树', original);
  async function verifyTree(label) {
    const observed = await treeDigest(ctx.workspaceRoot);
    evidence(label, observed);
    assert.deepEqual(observed, original, label + ' 发生变化');
  }
  const upgrade = await install(ctx, 'upgrade', evidence);
  assert.equal(upgrade.upgraded, true, '未执行同目录覆盖升级');
  samePath(upgrade.installDir, ctx.installDir);
  await verifyTree('覆盖升级后目录树');
  // Verify ownership from the upgraded install manifest before launching its uninstaller.
  const manifest = await readJson(path.join(ctx.installDir, 'install-manifest.json'));
  assert.equal(manifest.registrySubkey, ctx.key);
  for (const [field, target] of Object.entries({ installDir: ctx.installDir, appDir: ctx.appRoot, launcherExe: ctx.launcher,
    uninstallerExe: ctx.uninstaller, desktopShortcut: ctx.links[0], startMenuDir: path.dirname(ctx.links[1]),
    startMenuShortcut: ctx.links[1], startMenuUninstallShortcut: ctx.links[2] })) samePath(manifest[field], target);
  const uninstall = await runNative(ctx, 'uninstall', ctx.uninstaller, ['--silent'], evidence);
  assert.equal(uninstall.selfDeleteScheduled, true);
  const start = Date.now();
  while (await exists(ctx.installDir) && Date.now() - start < 45_000) await delay(200);
  const removed = { waitedMs: Date.now() - start, directoryExists: await exists(ctx.installDir),
    linksExist: await Promise.all(ctx.links.map(exists)), registry: registry(ctx) };
  evidence('卸载后检查', removed);
  assert.equal(removed.directoryExists, false, '超过 45 秒安装目录仍存在');
  assert.deepEqual(removed.linksExist, [false, false, false]);
  assert.equal(removed.registry, null);
  await verifyTree('卸载后目录树');
  assert.equal(digestFile(ctx.installer), ctx.sha256, '重装文件 SHA-256 改变');
  const reinstall = await install(ctx, 'reinstall', evidence);
  assert.equal(reinstall.upgraded, false);
  assert.equal(reinstall.extractedFiles, ctx.payloadEntries);
  const reopened = await runInstalledBusiness('snapshot', ctx, evidence);
  evidence('重装后重开原案', reopened);
  assert.deepEqual(reopened, snapshot, '重装后案件快照不符');
  return '覆盖升级与卸载后的工作区树摘要均一致。重装后重新打开原案，案件 ID、材料数和复核摘要一致。';
}

function markdown(report) {
  const escape = value => String(value).replaceAll('|', '\\|').replace(/[\r\n]+/gu, ' ');
  return ['# Windows 安装包业务验收', '',
    '系统 ' + escape(report.system.version) + ' · ' + escape(report.system.arch) + ' · CPU ' + escape(report.system.cpu),
    '', 'EXE 实测 SHA-256 `' + (report.installer.sha256 ?? '未取得') + '`，字节数 ' + (report.installer.bytes ?? '未取得'),
    '', '| 测试项 | 通过／失败／受阻 | 实际现象 | 证据 |', '| --- | --- | --- | --- |',
    ...report.items.map(item => '| ' + item.id + '. ' + item.name + ' | ' + statusZh[item.status] + ' | ' +
      escape(item.actual) + ' | ' + (Object.keys(item.evidence).map(escape).join('、') || '无本项运行记录') + ' |'),
    '', '各项测量值见同目录 report.json。', ...report.cleanup.errors.map(message => '清理异常 ' + escape(message)), ''].join('\n');
}

async function verifyWindowsMain() {
  const { values } = parseArgs({ options: { installer: { type: 'string' }, 'expected-sha256': { type: 'string' },
    'expected-entries': { type: 'string' }, 'release-tag': { type: 'string' },
    'report-dir': { type: 'string' } } });
  assert.ok(values.installer && values['report-dir'], '需要 --installer、--expected-sha256、--release-tag、--expected-entries 和 --report-dir');
  const installer = path.resolve(values.installer);
  const dir = path.resolve(values['report-dir']);
  const expected = values['expected-sha256']?.toLowerCase();
  await fs.mkdir(dir, { recursive: true });
  const report = { startedAt: new Date().toISOString(), passed: false, installer: { path: installer, expectedSha256: expected },
    system: { version: os.version() + ' (' + os.release() + ')', arch: os.arch(), cpu: os.cpus()[0]?.model ?? '未知' },
    items: stageNames.map((name, i) => ({ id: i + 1, name, status: 'blocked', actual: '等待前置步骤', evidence: {} })),
    cleanup: { errors: [] } };
  const jsonPath = path.join(dir, 'report.json');
  const mdPath = path.join(dir, 'summary.md');
  assert.ok(!await exists(jsonPath) && !await exists(mdPath), '请使用新的报告目录，避免覆盖既有证据');
  const save = async () => {
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2) + '\n');
    await fs.writeFile(mdPath, markdown(report));
  };
  let ctx, scratch, ownsKey = false;
  async function stage(id, prerequisites, run) {
    const item = report.items[id - 1];
    const missed = prerequisites.find(n => report.items[n - 1].status !== 'passed');
    if (missed) { item.actual = '前置第 ' + missed + ' 项未通过，本项未执行'; return; }
    try {
      item.actual = await run((name, data) => { item.evidence[name] = data; });
      item.status = 'passed';
    } catch (error) {
      item.status = error.blocked ? 'blocked' : 'failed';
      item.actual = String(error.message).slice(0, 1200);
    }
    await save();
  }
  try {
    await stage(1, [], async evidence => {
      assert.match(expected ?? '', /^[\da-f]{64}$/u, '期望 SHA-256 格式错误');
      report.installer.bytes = (await fs.stat(installer)).size;
      report.installer.sha256 = digestFile(installer);
      evidence('EXE 摘要', { expected, measured: report.installer.sha256, bytes: report.installer.bytes });
      assert.equal(report.installer.sha256, expected, 'SHA-256 不匹配，已停止执行安装包');
      evidence('PE64', await inspectPe64(installer));
      const { metadata, footerVersion } = readInstallerTrailer(installer);
      evidence('CRSETUP1', { footerVersion, metadata });
      assert.equal(metadata.productName, product);
      assert.equal(metadata.publisher, publisher);
      const payloadEntries = checkReleasePayload(metadata, values['release-tag'], values['expected-entries']);
      evidence('发布与构建记录', { tag: values['release-tag'], expectedEntries: payloadEntries });
      assert.equal(metadata.archiveRoot, 'CaseRedactor-Paddle');
      assert.equal(process.platform, 'win32', '原生验收需要 Windows');
      scratch = realpathSync.native(await fs.mkdtemp(path.join(realpathSync.native(os.tmpdir()), 'cr-e2e-')));
      ctx = { ...isolatedPaths(scratch), installer, sha256: expected, payloadEntries };
      for (const folder of [ctx.env.TEMP, ctx.env.LOCALAPPDATA, ctx.env.APPDATA, ctx.desktop, ctx.startMenu]) {
        await fs.mkdir(folder, { recursive: true });
      }
      assert.equal(registry(ctx), null, '测试注册表键必须是新键');
      ownsKey = true;
      const verified = await runNative(ctx, 'verify', installer, ['--verify-only', ...ctx.scope], evidence);
      assert.equal(verified.payloadSha256, metadata.payloadSha256);
      assert.equal(verified.mode, 'verify-only');
      return 'EXE 摘要、PE64、发布者、版本、产品名和 ' + payloadEntries + ' 个载荷条目均匹配，安装器完整性校验成功。';
    });
    await stage(2, [1], async evidence => {
      const result = await install(ctx, 'install', evidence);
      assert.equal(result.extractedFiles, ctx.payloadEntries, '实际解压条目不符');
      assert.equal(result.upgraded, false);
      samePath(result.appDir, ctx.appRoot);
      const links = readLinks(ctx);
      evidence('Unicode 快捷方式', links);
      const registration = registry(ctx);
      evidence('隔离 HKCU', registration);
      assert.equal(registration?.DisplayName, product);
      assert.equal(registration.Publisher, publisher);
      samePath(registration.InstallLocation, ctx.installDir);
      await selfCheck(ctx, evidence);
      await productionSmoke(ctx, links[1], evidence);
      const created = await runInstalledBusiness('create', ctx, evidence);
      assert.match(created.workspaceId, /^[\da-f-]{36}$/iu);
      ctx.workspaceId = created.workspaceId;
      return '实际解压 ' + result.extractedFiles + ' 个文件，三个快捷方式和 HKCU 署名通过，自检通过，生产窗口就绪并已建案 ' + ctx.workspaceId;
    });
    await stage(3, [2], async evidence => {
      const result = await runInstalledBusiness('exercise', ctx, evidence);
      evidence('业务回读', result);
      return '合成扫描页完成离线 OCR 和四类识别，已复核导出，步骤 05 Word 正文已回读。';
    });
    await stage(4, [2], async evidence => {
      evidence('SecretPrompt PE64', await inspectPe64(path.join(ctx.appRoot, 'out/native/SecretPrompt.exe')));
      const result = await runInstalledBusiness('vault', ctx, evidence);
      evidence('封印与重开', result);
      return '真实封印取消、双次确认、关闭重开及同口令审计校验通过。';
    });
    await stage(5, [2], evidence => verifyLifecycle(ctx, evidence));
  } finally {
    if (ownsKey) {
      try {
        powershell(ctx, '[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($env:E2E_KEY, $false)', { E2E_KEY: ctx.key });
        report.cleanup.registryRemoved = registry(ctx) === null;
        assert.ok(report.cleanup.registryRemoved);
      } catch (error) { report.cleanup.errors.push('注册表 ' + error.message); }
    }
    if (scratch) {
      try {
        samePath(path.dirname(realpathSync.native(scratch)), realpathSync.native(os.tmpdir()));
        assert.match(path.basename(scratch), /^cr-e2e-[\w-]+$/u);
        await fs.rm(scratch, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
        report.cleanup.tempDirectoryRemoved = !await exists(scratch);
        assert.ok(report.cleanup.tempDirectoryRemoved);
      } catch (error) { report.cleanup.errors.push('临时目录 ' + error.message); }
    }
    report.passed = report.items.every(item => item.status === 'passed') && !report.cleanup.errors.length;
    report.finishedAt = new Date().toISOString();
    await save();
  }
  if (!report.passed) process.exitCode = 1;
}

// Installed business worker.
const fieldValues = Object.freeze({
  name: '张明远', phone: '13800138000', id_card: '110105199001011234', email: 'ops@example.com',
});

function businessCheck(ok, message, blocked = false) {
  if (!ok) throw Object.assign(new Error(message), { acceptanceMessage: message, blocked });
}

function businessHash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// The installed case and release controllers run several isolated jobs in sequence.
// Plan and publish use the real-window limits in release-ipc-acceptance-budget.ts.
const exerciseSteps = [
  ['已安装窗口模块', 60_000], ['纯图像合成扫描 PDF', 120_000], ['扫描件导入', 120_000],
  ['扫描件 OCR', 600_000], ['OCR 文本回读', 120_000], ['四类识别', 300_000],
  ['候选项分组', 240_000], ['四类字段复核', 300_000], ['区域脱敏计划', 300_000],
  ['区域脱敏渲染', 900_000], ['复核预览', 300_000], ['复核预览确认', 300_000],
  ['脱敏发布计划', 1_300_000], ['脱敏发布', 1_900_000], ['脱敏发布核验', 120_000],
  ['Word正文准备', 90_000], ['Word复敏映射', 120_000], ['Word渲染', 90_000],
  ['Word复敏导出', 90_000], ['Word正文回读', 90_000], ['业务进程退出', 120_000],
];

export function watchExercise(onTimeout, onStep) {
  let index = 0, timer;
  function arm() {
    const [label, timeoutMs] = exerciseSteps[index];
    timer = setTimeout(() => {
      timer = undefined;
      onTimeout(label);
    }, timeoutMs);
    onStep(label, timeoutMs);
  }
  arm();
  return {
    completed(label) {
      if (!timer || index === exerciseSteps.length - 1 || exerciseSteps[index][0] !== label) return;
      clearTimeout(timer);
      index++;
      arm();
    },
    get pending() { return exerciseSteps[index][0]; },
    stop() { clearTimeout(timer); timer = undefined; },
  };
}

async function runInstalledBusiness(mode, { appRoot, electron, scratch, workspaceRoot, workspaceId, env }, evidence) {
  const dir = await fs.mkdtemp(path.join(scratch, mode + '-'));
  const job = { mode, appRoot, scratch, workspaceRoot, workspaceId };
  await fs.writeFile(path.join(dir, 'job.json'), JSON.stringify(job), { flag: 'wx' });
  const timeout = { create: 60000, vault: 180000, snapshot: 90000 }[mode];
  businessCheck(mode === 'exercise' || timeout, '未知案件验收阶段');
  const proc = spawn(electron, [fileURLToPath(import.meta.url), '--installed-business-worker', dir], {
    cwd: appRoot, env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true,
    stdio: mode === 'exercise' ? ['ignore', 'pipe', 'ignore'] : 'ignore',
  });
  const done = new Promise((resolve, reject) => {
    proc.once('error', reject);
    proc.once('close', resolve);
  });
  let stalled;
  function terminate(label) {
    stalled = label;
    if (proc.pid) spawnSync(path.join(env.SystemRoot, 'System32/taskkill.exe'),
      ['/pid', String(proc.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore', timeout: 15000 });
    proc.kill();
  }
  let watchdog, lines, timer;
  if (mode === 'exercise') {
    let previous, started;
    watchdog = watchExercise(terminate, (label, ms) => {
      const now = performance.now();
      const completed = previous ? previous + '已完成（' + ((now - started) / 1000).toFixed(1) + ' 秒），' : '';
      console.log('[exercise] ' + completed + '等待' + label + '（上限 ' + ms / 1000 + ' 秒）');
      previous = label;
      started = now;
    });
    lines = createInterface({ input: proc.stdout });
    lines.on('line', label => watchdog.completed(label));
  } else {
    timer = setTimeout(() => terminate(mode), timeout);
  }
  let exit;
  try { exit = await done; } finally {
    clearTimeout(timer);
    lines?.close();
    watchdog?.stop();
    const events = await fs.readFile(path.join(dir, 'events.jsonl'), 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    for (const line of events.split('\n').slice(0, -1)) {
      const { label, facts } = JSON.parse(line);
      await evidence(label, facts);
    }
  }
  businessCheck(!stalled, '已安装 Electron 业务阶段超时 / ' + mode + ' / ' + stalled);
  const receipt = await fs.readFile(path.join(dir, 'result.json'), 'utf8').then(JSON.parse).catch(() => null);
  businessCheck(receipt && receipt.ok && exit === 0, receipt?.reason ?? ('已安装 Electron 业务进程退出 / ' + mode + ' / ' + exit), receipt?.blocked === true);
  if (watchdog) businessCheck(watchdog.pending === '业务进程退出', '缺少业务步骤回执 / ' + watchdog.pending);
  return receipt.value;
}

async function loadInstalledBusiness(appRoot, evidence) {
  const folder = path.join(appRoot, 'out/main/chunks');
  const names = (await fs.readdir(folder)).filter(name => /^window-[^/\\]+\.js$/u.test(name));
  businessCheck(names.length === 1, '无法唯一定位已安装的 window 模块');
  const chunk = path.join(folder, names[0]);
  const source = await fs.readFile(chunk, 'utf8');
  const url = pathToFileURL(chunk).href;
  const namesToExpose = ['WorkspaceStore', 'nativeCaseChannel', 'nativeReleaseChannel', 'importSelected', 'listImports',
    'MineruOcrService', 'DocumentRoutingService', 'RouteRecordStore',
    'sensitiveCategoryCatalog', 'canonicalJson', 'reviewContextDigest', 'decisionTrailDigest', 'readinessPreviewDigest',
    'runReleaseAuditVerify', 'prepareWordText', 'restoreArtifactText', 'renderWord', 'saveWord'];
  // The installed module also imports GUI symbols. Each GUI call throws in this backend-only worker.
  const unavailable = "const deny = () => { throw Error('GUI unavailable in Node mode'); }; " +
    "const ui = new Proxy(deny, {get:deny, construct:deny, apply:deny}); export {ui as app,ui as dialog,ui as BrowserWindow,ui as clipboard};";
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'electron' && context.parentURL === url) return {
        url: 'data:text/javascript,' + encodeURIComponent(unavailable), shortCircuit: true,
      };
      return next(specifier, context);
    },
    load(specifier, context, next) {
      if (specifier !== url) return next(specifier, context);
      return { format: 'module', shortCircuit: true, source: source +
        '\nexport const winAcceptance = {' + namesToExpose.join(', ') + '};\n' };
    },
  });
  try {
    const api = (await import(url)).winAcceptance;
    evidence('已安装窗口模块', { chunk: names[0], sha256: businessHash(source), electron: process.versions.electron });
    return api;
  } finally { hooks.deregister(); }
}

async function openBusiness(job, api, evidence, collectSecret) {
  const { appRoot, scratch, workspaceRoot, workspaceId } = job;
  const version = JSON.parse(await fs.readFile(path.join(appRoot, 'package.json'), 'utf8')).version;
  const store = new api.WorkspaceStore(workspaceRoot, version);
  const roots = { installRoot: appRoot, recoveryRoot: path.join(scratch, 'engine-recovery') };
  await fs.mkdir(roots.recoveryRoot, { recursive: true });
  const channel = api.nativeCaseChannel(store, { ...roots, scanTimeoutMs: 120000, collectSecret });
  const release = api.nativeReleaseChannel(store, channel, roots);
  const close = async () => businessCheck(await channel.session.reclaimAll(), '案件引擎退出失败');
  try {
    if (workspaceId) {
      const workspace = await store.open(workspaceId);
      businessCheck(workspace.workspaceId === workspaceId && workspace.storageFormat === 'activation-v2', '重开已登记 v2 案件失败');
      const switched = await channel.session.switchTo(workspaceId, { prepare: id => channel.controller.refresh(id) });
      businessCheck(switched.ok, '切换案件失败 / ' + (switched.code ?? 'UNKNOWN'));
    }
    async function request(controller, action, fields = {}) {
      const reply = await controller.handle({ protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...fields }, () => true);
      if (!reply.ok) throw Object.assign(new Error(action), { acceptanceMessage: action + ' / ' + reply.error.code, code: reply.error.code });
      return reply.result;
    }
    return { ...job, api, roots, store, channel, evidence, close,
      ask: (action, fields) => request(channel.controller, action, fields),
      publish: (action, fields) => request(release.controller, action, fields) };
  } catch (error) { await close(); throw error; }
}

async function createBusiness(ctx) {
  const parent = path.join(ctx.scratch, '合成案件发布');
  await fs.mkdir(parent);
  const workspace = await ctx.store.createV2(parent, 'Windows 云端合成扫描验收');
  const reopened = await ctx.store.open(workspace.workspaceId);
  businessCheck(reopened.workspaceId === workspace.workspaceId && reopened.storageFormat === 'activation-v2',
    '新建的 v2 案件无法重开');
  ctx.evidence('新建并重开案件', { workspaceId: reopened.workspaceId, storageFormat: reopened.storageFormat });
  return { workspaceId: reopened.workspaceId };
}

async function snapshotBusiness(ctx) {
  const imported = await ctx.api.listImports(ctx.store, ctx.workspaceId);
  const snapshot = await ctx.ask('review.snapshot');
  businessCheck(imported.documents.length > 0 && snapshot.listing.rows.length > 0, '原案缺少材料或复核结果');
  return { workspaceId: ctx.workspaceId, materialCount: imported.documents.length,
    reviewSha256: businessHash(ctx.api.canonicalJson(snapshot)) };
}

async function vaultBusiness(job, api, evidence) {
  const secret = Buffer.from(randomUUID());
  let prompts = 0, cancelled = true;
  const collectSecret = async () => { prompts++; return cancelled ? null : Buffer.from(secret); };
  const open = () => openBusiness(job, api, evidence, collectSecret);
  try {
    const ctx = await open();
    try {
      const initial = await ctx.ask('vault.status');
      businessCheck(initial.state === 'missing', '原案的映射已存在或无效');
      businessCheck(/^[a-f0-9]{64}$/u.test(initial.resolutionDigest ?? ''), '原案没有可封印的分组结果', true);
      const seal = () => ctx.ask('vault.seal', { resolutionDigest: initial.resolutionDigest,
        createOnly: true, clientToken: randomUUID() });
      await assert.rejects(seal, { code: 'SENSITIVE_VAULT_KEY_UNAVAILABLE' });
      const afterCancel = await ctx.ask('vault.status');
      businessCheck(prompts === 1 && afterCancel.state === 'missing' &&
        afterCancel.resolutionDigest === initial.resolutionDigest, '取消封印后映射状态或提示次数不符');
      evidence('取消封印', { prompts, state: afterCancel.state });

      cancelled = false;
      prompts = 0;
      const sealed = await seal();
      const status = await ctx.ask('vault.status');
      businessCheck(prompts === 2 && status.state === 'ready' && sealed.caseId === job.workspaceId &&
        sealed.recordCount > 0, '双次确认或封印收据不符');
      evidence('双次确认封印', { prompts, state: status.state, recordCount: sealed.recordCount,
        envelopeSha256: sealed.envelopeSha256 });
    } finally { await ctx.close(); }

    const reopened = await open();
    try {
      const status = await reopened.ask('vault.status');
      businessCheck(status.state === 'ready', '重开案件后无法读取已封印的映射');
      prompts = 0;
      const verified = await api.runReleaseAuditVerify({ ...reopened.roots, store: reopened.store,
        caseController: reopened.channel.controller, collectSecret },
      { protocolVersion: 1, requestId: randomUUID(), workspaceId: job.workspaceId, action: 'audit.verify' },
      AbortSignal.timeout(120_000));
      evidence('重开后同口令审计', { prompts, ok: verified.ok, claims: verified.claims, issues: verified.issues });
      businessCheck(prompts === 1 && verified.ok && verified.claims.envelope === true &&
        verified.claims.binding === true && verified.claims.tokens === true && verified.issues.length === 0,
      '重开后同口令审计失败');
      return { workspaceId: job.workspaceId, state: status.state, claims: verified.claims };
    } finally { await reopened.close(); }
  } finally { secret.fill(0); }
}

function packagedPython(ctx, script, args, input) {
  const python = path.join(ctx.appRoot, '.runtime/paddleocr-cpu/python/python.exe');
  const proc = spawnSync(python, ['-I', '-B', '-X', 'utf8', '-c', script, ...args], {
    cwd: ctx.appRoot, input: input === undefined ? undefined : JSON.stringify(input),
    encoding: 'utf8', windowsHide: true, timeout: 40000, maxBuffer: 1024 * 1024,
  });
  businessCheck(!proc.error && proc.status === 0, '包内 Python 检查失败 / ' + (proc.error?.code ?? proc.status) +
    ' / ' + (proc.stderr?.match(/(?:AssertionError|RuntimeError|ValueError|ModuleNotFoundError|OSError|FileNotFoundError): [^\r\n]{1,120}/u)?.[0] ?? '无成功回执'));
  return JSON.parse(proc.stdout);
}

async function createBusinessFixture(ctx) {
  const pdf = path.join(ctx.scratch, '合成扫描件.pdf');
  const facts = packagedPython(ctx, `import json, os, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import pypdfium2 as pdfium
from pypdfium2 import raw
values = json.load(sys.stdin)
fonts = Path(os.environ['SystemRoot']) / 'Fonts'
labels = {'name': '姓名', 'phone': '手机号码', 'id_card': '身份证号', 'email': '电子邮箱'}
# Reject a missing-glyph box even if the font file itself is present.
letters = set(''.join(labels.values()) + values['name'])
font = None
for name in ['msyh.ttc', 'simsun.ttc', 'simhei.ttf', 'Deng.ttf', 'msjh.ttc', 'msgothic.ttc', 'YuGothM.ttc']:
    candidate = fonts / name
    if not candidate.is_file(): continue
    trial = ImageFont.truetype(str(candidate), 50)
    missing = bytes(trial.getmask(chr(0x10ffff)))
    if all(bytes(trial.getmask(c)) not in (b'', missing) for c in letters):
        font = trial
        break
if font is None: raise RuntimeError('No installed system font covers synthetic Chinese text')
image = Image.new('RGB', (1600, 680), 'white')
draw = ImageDraw.Draw(image)
for i, (key, label) in enumerate(labels.items()):
    draw.text((72, 48 + i * 145), label + '：' + values[key], font=font, fill='black')
image.save(sys.argv[1], 'PDF', resolution=150, quality=100, subsampling=0)
with pdfium.PdfDocument(sys.argv[1]) as doc:
    assert len(doc) == 1
    page = doc[0]
    chars = page.get_textpage().count_chars()
    images = len(list(page.get_objects(filter=[raw.FPDF_PAGEOBJ_IMAGE])))
    assert chars == 0 and images > 0, 'fixture has a text layer or no image'
    print(json.dumps(dict(pages=len(doc), textCharacters=chars, imageObjects=images, font=name)))`, [pdf], fieldValues);
  facts.sha256 = businessHash(await fs.readFile(pdf));
  ctx.evidence('纯图像合成扫描 PDF', facts);
  return { pdf, sha256: facts.sha256 };
}

async function recognizeBusinessScan(ctx) {
  const { api, store, workspaceId } = ctx;
  const fixture = await createBusinessFixture(ctx);
  const imported = await api.importSelected(store, workspaceId, [fixture.pdf]);
  const [material] = imported.documents;
  businessCheck(imported.lastBatch?.rejected.length === 0 && imported.documents.length === 1 &&
    material.sha256 === fixture.sha256, '合成扫描件未成功导入');
  const { materialId } = material;
  ctx.evidence('扫描件导入', { materialId, sha256: material.sha256 });
  const router = new api.DocumentRoutingService(store, { mineru: new api.MineruOcrService(store, ctx.appRoot) });
  let route, token, tokenError;
  const routeFacts = () => ({ materialId, status: route?.status, attempts: route?.attempts, token });
  try {
    route = await router.route({ workspaceId, materialId, mode: 'auto', timeoutMs: 420000 }, {
      onStarted(pid) {
        try { token = inspectOcrToken(ctx, pid); }
        catch (error) { tokenError = error; }
      },
    });
    businessCheck(route.status === 'succeeded' && route.finalEngine === 'mineru' &&
      route.attempts.some(item => item.status === 'succeeded' && item.engineVersion.startsWith('paddleocr-')),
    '离线 Paddle OCR 失败 / ' + (route.errorCode ?? route.status));
    if (tokenError) throw tokenError;
    businessCheck(token?.isAppContainer === 1 && token.capabilityCount === 0, 'OCR 工作进程隔离凭据不符');
  } catch (error) {
    ctx.evidence('扫描件 OCR 诊断', routeFacts());
    throw error;
  } finally { await router.close(); }
  ctx.evidence('扫描件 OCR', routeFacts());
  const source = await new api.RouteRecordStore(store).parsedTextSource(workspaceId, materialId);
  businessCheck(source?.sourceKind === 'ocr' && source.sourceSha256 === fixture.sha256, 'OCR 收据与合成扫描件不符');
  ctx.evidence('OCR 文本回读', { materialId, sourceSha256: source.sourceSha256 });
  return { materialId, ocrText: source.material.text };
}

async function reviewBusinessScan(ctx, materialId, ocrText) {
  const { api, ask } = ctx;
  const current = await ask('policy.get');
  const policy = await ask('policy.set', { expectedPolicyDigest: current.policyDigest,
    policy: { policyVersion: api.sensitiveCategoryCatalog.policyVersion, enabled: Object.keys(fieldValues) },
    clientToken: randomUUID() });
  await ask('scan.run', { policyDigest: policy.policyDigest, materialIds: [materialId],
    timeoutMs: 120000, clientToken: randomUUID() });
  const scanned = await ask('scan.receipt');
  businessCheck(scanned.receipt && !scanned.stale, '缺少本次识别收据');
  const scanReceiptDigest = businessHash(api.canonicalJson(scanned.receipt));
  ctx.evidence('四类识别', { scanReceiptDigest });
  await ask('resolve.run', { scanReceiptDigest, clientToken: randomUUID() });
  const listing = await ask('review.list');
  const fields = Object.entries(fieldValues).map(([category, raw]) => {
    const row = listing.rows.find(item => item.categoryId === category && item.text === raw);
    return { category, raw, token: row?.suggestedToken };
  });
  businessCheck(fields.every(field => field.token && ocrText.includes(field.raw)), '四类字段未全部通过 OCR 与识别');
  ctx.evidence('候选项分组', { rowCount: listing.rows.length, categoryCount: fields.length });
  const reviewContextDigest = await api.reviewContextDigest(listing);
  for (const row of listing.rows) {
    const state = await ask('decisions.state');
    await ask('review.decide', { kind: 'confirm', rowId: row.rowId, actor: 'lawyer-1',
      expectedDecisionDigest: api.decisionTrailDigest(state), reviewContextDigest, clientToken: randomUUID() });
  }
  const snapshot = await ask('review.snapshot');
  businessCheck(snapshot.decision.stats.readyToPublish, '复核决定尚未就绪');
  ctx.evidence('四类字段复核', { categories: fields.map(field => field.category), stats: snapshot.decision.stats });
  const plan = await ask('region.final-plan');
  const [document] = plan.materials;
  businessCheck(plan.publishable && plan.materials.length === 1 && document.documentId === materialId &&
    document.pages.length === 1, '区域计划与扫描件不符');
  const [page] = document.pages;
  const covered = new Set(page.boxes.flatMap(box => box.rowIds));
  businessCheck(listing.rows.every(row => covered.has(row.rowId)), '区域计划未覆盖全部复核项');
  ctx.evidence('区域脱敏计划', { planDigest: plan.planDigest, coveredRows: covered.size });
  const rendered = await ask('region.render', { planDigest: plan.planDigest, clientToken: randomUUID() });
  const [painted] = rendered.pages;
  businessCheck(rendered.planDigest === plan.planDigest && rendered.pages.length === 1 && painted.documentId === materialId &&
    painted.sourceSha256 === page.imageSha256 && painted.changedPixelCount > 0 && painted.outsideChangedPixelCount === 0,
  '扫描页脱敏渲染结果不符');
  ctx.evidence('区域脱敏渲染', { sha256: painted.sha256, changedPixels: painted.changedPixelCount,
    outsideChangedPixels: painted.outsideChangedPixelCount });
  const preview = await ask('review.preview');
  businessCheck(preview.publishable, '复核预览未允许发布');
  const expectedPreviewDigest = await api.readinessPreviewDigest(preview, plan.contextDigest);
  ctx.evidence('复核预览', { expectedPreviewDigest });
  const confirmation = await ask('review.confirm-preview', { expectedPreviewDigest, clientToken: randomUUID() });
  businessCheck(confirmation.previewDigest === expectedPreviewDigest, '预览确认摘要不符');
  ctx.evidence('复核预览确认', { previewDigest: confirmation.previewDigest });
  return { fields, painted, expectedPreviewDigest };
}

async function verifyBusinessWord(ctx, publishRoot, markdownText, fields) {
  const { api, appRoot, store, workspaceId } = ctx;
  const model = await api.prepareWordText(markdownText, 'md', appRoot);
  ctx.evidence('Word正文准备', { textLength: model.text.length });
  const destination = path.join(ctx.scratch, '复敏正文.docx');
  const protectedRoots = [publishRoot, store.internalRoot, ...await store.registeredPublishRoots()];
  const byteLength = await ctx.channel.controller.withArtifactRestoreMapping(workspaceId, async (pairs, signal) => {
    const restored = api.restoreArtifactText(model.text, pairs);
    businessCheck(restored.count >= fields.length && !restored.unmatched.length && !restored.ambiguous.length,
      '复敏映射数量或代称不符');
    ctx.evidence('Word复敏映射', { replacements: restored.count });
    const bytes = await api.renderWord(model, pairs, restored.restoredText, appRoot, signal);
    ctx.evidence('Word渲染', { bytes: bytes.length });
    await api.saveWord(protectedRoots, destination, bytes, () => signal.throwIfAborted());
    return bytes.length;
  });
  ctx.evidence('Word复敏导出', { bytes: byteLength });
  const body = packagedPython(ctx, `import json, sys
from zipfile import ZipFile
from xml.etree import ElementTree
ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
with ZipFile(sys.argv[1]) as doc:
    body = ElementTree.fromstring(doc.read('word/document.xml')).find('w:body', ns)
    paragraphs = [''.join(run.text or '' for run in p.findall('.//w:t', ns)) for p in body.findall('.//w:p', ns)]
    print(json.dumps('\\n'.join(paragraphs)))`, [destination]);
  businessCheck(fields.every(field => body.includes(field.raw) && !body.includes(field.token)), 'Word 正文未逐项还原');
  const word = { sha256: digestFile(destination), checkedCategories: fields.map(field => field.category) };
  ctx.evidence('Word正文回读', word);
  return word;
}

async function exerciseBusiness(ctx) {
  const { materialId, ocrText } = await recognizeBusinessScan(ctx);
  const { fields, painted, expectedPreviewDigest } = await reviewBusinessScan(ctx, materialId, ocrText);
  const plan = await ctx.publish('release.plan', { expectedPreviewDigest });
  businessCheck(plan.publishable, '发布计划受阻 / ' + plan.blockers.join(','));
  ctx.evidence('脱敏发布计划', { releaseId: plan.releaseId, planDigest: plan.planDigest });
  const result = await ctx.publish('release.publish', { releaseId: plan.releaseId, planDigest: plan.planDigest,
    reviewer: 'lawyer-1', expectedPreviewDigest, clientToken: randomUUID() });
  businessCheck(result.current.releaseId === plan.releaseId, '发布版本与计划不符');
  ctx.evidence('脱敏发布', { releaseId: result.current.releaseId, manifestSha256: result.current.manifestSha256 });
  const { publishRoot } = await ctx.store.businessContext(ctx.workspaceId);
  const version = path.join(publishRoot, 'versions', plan.releaseId);
  const manifestBytes = await fs.readFile(path.join(version, 'manifest.json'));
  businessCheck(businessHash(manifestBytes) === result.current.manifestSha256, '发布清单摘要不符');
  const manifest = JSON.parse(manifestBytes);
  businessCheck(manifest.releaseId === plan.releaseId, '发布清单版本不符');
  const image = manifest.entries.find(entry => entry.path === 'assets/' + painted.sha256 + '.png');
  businessCheck(image?.digest === painted.sha256 && image.byteSize === painted.bytes &&
    digestFile(path.join(version, image.path)) === painted.sha256, '已发布扫描图像与渲染收据不符');
  const documents = manifest.entries.filter(entry => /^documents\/[^/\\]+\.md$/u.test(entry.path));
  businessCheck(documents.length === 1, '发布清单必须含一个脱敏文书');
  const [doc] = documents;
  const exported = await fs.readFile(path.join(version, doc.path));
  businessCheck(exported.length === doc.byteSize && businessHash(exported) === doc.digest, '发布文书摘要不符');
  const text = new TextDecoder('utf8', { fatal: true }).decode(exported);
  businessCheck(fields.every(field => text.includes(field.token) && !text.includes(field.raw)), '发布文书字段脱敏不符');
  ctx.evidence('脱敏发布核验', { documentSha256: doc.digest, imageSha256: painted.sha256, fieldsChecked: fields.length });
  const word = await verifyBusinessWord(ctx, publishRoot, text, fields);
  return { workspaceId: ctx.workspaceId, materialId, exportedSha256: doc.digest, renderedSha256: painted.sha256, word };
}

// Observe the OCR worker before the real host sends it the request. Only read its Windows token.
function inspectOcrToken(ctx, pid) {
  return packagedPython(ctx, `import ctypes as c, json, sys
from ctypes import wintypes as w
k = c.WinDLL('kernel32', use_last_error=True)
a = c.WinDLL('advapi32', use_last_error=True)
k.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
k.OpenProcess.restype = w.HANDLE
k.CloseHandle.argtypes = [w.HANDLE]
a.OpenProcessToken.argtypes = [w.HANDLE, w.DWORD, c.POINTER(w.HANDLE)]
a.GetTokenInformation.argtypes = [w.HANDLE, c.c_int, w.LPVOID, w.DWORD, c.POINTER(w.DWORD)]
process = k.OpenProcess(0x1000, False, int(sys.argv[1]))
if not process: raise c.WinError(c.get_last_error())
token = w.HANDLE()
try:
    if not a.OpenProcessToken(process, 0x0008, c.byref(token)): raise c.WinError(c.get_last_error())
    def first_dword(kind):
        size = w.DWORD()
        a.GetTokenInformation(token, kind, None, 0, c.byref(size))
        buf = c.create_string_buffer(size.value)
        if not a.GetTokenInformation(token, kind, buf, len(buf), c.byref(size)): raise c.WinError(c.get_last_error())
        return w.DWORD.from_buffer(buf).value
    print(json.dumps(dict(pid=int(sys.argv[1]), isAppContainer=first_dword(29), capabilityCount=first_dword(30))))
finally:
    if token: k.CloseHandle(token)
    k.CloseHandle(process)`, [String(pid)]);
}

async function runBusinessWorker(dir) {
  const job = await readJson(path.join(dir, 'job.json'));
  const evidence = (label, facts) => {
    appendFileSync(path.join(dir, 'events.jsonl'), JSON.stringify({ label, facts }) + '\n');
    if (job.mode === 'exercise') process.stdout.write(label + '\n');
  };
  let receipt;
  try {
    businessCheck(process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1',
      '案件验收需要安装包内的 Electron');
    const api = await loadInstalledBusiness(job.appRoot, evidence);
    let value;
    if (job.mode === 'vault') {
      value = await vaultBusiness(job, api, evidence);
    } else {
      const ctx = await openBusiness(job, api, evidence);
      try {
        switch (job.mode) {
          case 'create': value = await createBusiness(ctx); break;
          case 'exercise': value = await exerciseBusiness(ctx); break;
          case 'snapshot': value = await snapshotBusiness(ctx); break;
          default: throw new Error('未知案件验收阶段');
        }
      } finally { await ctx.close(); }
    }
    receipt = { ok: true, value };
  } catch (error) {
    receipt = { ok: false, blocked: error.blocked === true,
      reason: error.acceptanceMessage ?? ('案件验收失败 / ' + job.mode + ' / ' + (error.code ?? error.name)) };
    process.exitCode = 1;
  }
  await fs.writeFile(path.join(dir, 'result.json'), JSON.stringify(receipt), { flag: 'wx' });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--installed-business-worker') {
    await runBusinessWorker(process.argv[3]);
  } else {
    await verifyWindowsMain();
  }
}
