import { spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import { appendFileSync, createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import * as path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { MACOS_BUNDLE_NAME, verifyMacOSAppBundle } from './build-macos-app.mjs';

const run9Sha256 = '7b8b12ddc7ebf683605acbe27ee219982ea4ad99d44bfa2dbd7c3497e6612feb';
function installationPaths(bundleName) {
  ensure(/^\p{Script=Han}+\.app$/u.test(bundleName), '卷内应用名称异常');
  const appBundle = '/Applications/' + bundleName;
  const contents = path.join(appBundle, 'Contents');
  return { bundleName, appBundle, contents, appRoot: path.join(contents, 'Resources/app'),
    launcher: path.join(contents, 'MacOS', path.basename(bundleName, '.app')),
    electron: path.join(contents, 'Frameworks/Electron.app/Contents/MacOS/Electron') };
}

export function mountedInstallation(names, digest) {
  if (digest !== run9Sha256) return installationPaths(MACOS_BUNDLE_NAME);
  const apps = names.filter(name => name.endsWith('.app'));
  ensure(apps.length === 1, '第 9 次构建卷内应有一个应用');
  return installationPaths(apps[0]);
}
const workspaceRoot = path.join(homedir(), 'Library/Application Support/CaseRedactor/workspaces');
const networkBoundary = '云端 runner 无法关闭宿主机物理网卡。产品使用 sandbox-exec 的 (deny network*) 隔离 OCR 和引擎 worker；运行时观测见第 3 项。';
const stageNames = ['DMG 摘要校验', '挂载安装、系统评估与启动建案', '离线 OCR、敏感复核、导出与权限', '图形口令弹窗与内存口令验证', '卸载保留数据、重装并重开原案'];

function ensure(value, message) {
  if (!value) throw new Error(message);
}

function reason(error) {
  return error.code ? String(error.code) + ' ' + error.message : error.message;
}

async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const buf of createReadStream(file)) hash.update(buf);
  return hash.digest('hex');
}

// Called only with public command arguments. SecretPrompt uses its own private pipes.
function command(program, args, options = {}) {
  const r = spawnSync(program, args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024, ...options });
  return { command: [program, ...args], exit: r.status, signal: r.signal, stdout: r.stdout ?? '',
    stderr: r.stderr ?? '', ...(r.error && { error: reason(r.error) }) };
}

function checkedCommand(log, program, args, options) {
  const result = command(program, args, options);
  log(path.basename(program), result);
  ensure(result.exit === 0 && !result.error, program + ' 执行失败 ' + (result.error || result.stderr.trim() || result.signal || result.exit));
  return result;
}

async function missing(file) {
  try { await fs.lstat(file); return false; }
  catch (error) { if (error.code === 'ENOENT') return true; throw error; }
}

function cleanAppEnv(extra = {}) {
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', CASE_REDACTOR_PORTABLE: '1', PYTHONDONTWRITEBYTECODE: '1' };
  for (const name of ['HOME', 'USER', 'LOGNAME', 'LANG', 'TMPDIR']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return { ...env, ...extra };
}

async function attachAndInstall(dmg, scratch, log, digest) {
  const mount = await fs.mkdtemp(path.join(scratch, 'volume-'));
  checkedCommand(log, '/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', dmg, '-mountpoint', mount], { timeout: 120_000 });
  let copyError, layout;
  try {
    layout = mountedInstallation(await fs.readdir(mount), digest);
    const { appBundle, bundleName } = layout;
    ensure(await missing(appBundle), '目标 /Applications 已有同名应用，未覆盖');
    const source = path.join(mount, bundleName);
    ensure((await fs.lstat(source)).isDirectory(), '卷内缺少实际 app 目录');
    const link = path.join(mount, 'Applications');
    ensure((await fs.lstat(link)).isSymbolicLink() && await fs.readlink(link) === '/Applications', '卷内 Applications 链接异常');
    log('卷内结构', { app: bundleName, applicationsLink: await fs.readlink(link) });
    manifestCheck(log, source, digest, '挂载后');
    await fs.mkdir(appBundle, { mode: 0o755 });
    checkedCommand(log, '/usr/bin/ditto', [source, appBundle], { timeout: 180_000 });
    manifestCheck(log, appBundle, digest, '复制至 /Applications 后');
  } catch (error) { copyError = error; }
  // Detach errors and any preceding copy error are both retained.
  const eject = command('/usr/bin/hdiutil', ['detach', mount], { timeout: 60_000 });
  log('hdiutil detach', eject);
  const errors = [copyError && reason(copyError), (eject.exit !== 0 || eject.error) && ('弹出失败 ' + (eject.error || eject.stderr || eject.exit))].filter(Boolean);
  ensure(!errors.length, errors.join('；'));
  return layout;
}

function manifestCheck(log, appBundle, digest, stage) {
  const run9 = digest === run9Sha256;
  const { schemaVersion, arch, appVersion, synthetic, fileCount, totalBytes } = verifyMacOSAppBundle(appBundle, { run9, requireCurrent: !run9 });
  log(stage + ' macos-manifest.json 重新计量', { appBundle, schemaVersion, arch, appVersion, synthetic, fileCount, totalBytes });
  ensure(!synthetic && arch === 'arm64', '需要 arm64 实际安装包');
}

function validateSigningMode(mode, teamId) {
  ensure(mode === 'adhoc' || mode === 'release', 'SIGNING_MODE 必须为 adhoc 或 release');
  if (mode === 'release') ensure(/^[A-Z0-9]{10}$/u.test(teamId ?? ''), 'release 验收需要有效的 APPLE_TEAM_ID');
}

export function assessInstallation(functions, { mode = 'adhoc', teamId, appBundle, dmg, log, run = command }) {
  validateSigningMode(mode, teamId);
  const issues = [];
  for (const name of ['安装', '外层入口', '生产窗口就绪', '中文页面', '创建合成案件']) {
    const receipt = functions[name];
    if (receipt?.status !== '通过') issues.push({ name, status: receipt?.status === '失败' ? '失败' : '受阻', error: receipt?.error || '未取得实测结果' });
  }
  const installation = issues.some(issue => issue.status === '失败') ? '失败' : issues.length ? '受阻' : '通过';
  const checks = { installation };
  const observations = [issues.length ? issues.map(issue => issue.name + ' ' + issue.status + ' ' + issue.error).join('；')
    : '安装、启动及建案通过（DMG 挂载、复制、弹出、清单、外层入口及中文窗口均已验证）'];
  const passed = r => r.exit === 0 && !r.error && !r.signal;
  const passOrFail = r => passed(r) ? '通过' : '失败';
  function check(key, name, program, args, assess = passOrFail) {
    const receipt = run(program, args, { timeout: 180_000 });
    log(name, receipt);
    checks[key] = assess(receipt);
    const diagnostic = receipt.error || receipt.signal || receipt.stderr.trim() || receipt.stdout.trim() || '退出码 ' + receipt.exit;
    observations.push(name + ' ' + checks[key] + (checks[key] === '通过' ? '' : '（' + diagnostic + '）'));
  }
  function identity(receipt) {
    if (!passed(receipt)) return '失败';
    const lines = (receipt.stderr + '\n' + receipt.stdout).split(/\r?\n/u);
    if (mode === 'adhoc') return lines.includes('Signature=adhoc') ? '通过' : '失败';
    const teams = lines.filter(line => line.startsWith('TeamIdentifier='));
    return teams.length === 1 && teams[0] === 'TeamIdentifier=' + teamId
      && lines.some(line => line.startsWith('Authority=Developer ID Application: ')) ? '通过' : '失败';
  }
  function gatekeeper(key, label, target, args) {
    check(key, label, '/usr/sbin/spctl', ['--assess', '--verbose=4', '--type', ...args, target], receipt => {
      if (receipt.error || receipt.signal) return '失败';
      // spctl(8) assigns 3 specifically to a completed assessment that denied the target.
      if (receipt.exit === 3) return '拒绝';
      if (receipt.exit === 0 && !/^override=/mu.test(receipt.stderr + '\n' + receipt.stdout)) return '通过';
      return '失败';
    });
  }
  for (const [key, label, target] of [['outer', '外层应用', appBundle], ['electron', '包内 Electron', path.join(appBundle, 'Contents/Frameworks/Electron.app')]]) {
    check(key + 'Signature', label + '严格验签', '/usr/bin/codesign', ['--verify', '--deep', '--strict', target]);
    check(key + 'Identity', label + (mode === 'release' ? ' Developer ID / TeamIdentifier ' + teamId : ' ad-hoc 签名类型'),
      '/usr/bin/codesign', ['--display', '--verbose=4', target], identity);
  }
  if (mode === 'release') {
    check('dmgStapler', 'DMG 公证票据', '/usr/bin/xcrun', ['stapler', 'validate', dmg]);
    gatekeeper('dmgGatekeeper', 'DMG Gatekeeper', dmg, ['open', '--context', 'context:primary-signature']);
  }
  gatekeeper('appGatekeeper', '应用 Gatekeeper', appBundle, ['execute']);
  if (mode === 'adhoc' && [checks.outerSignature, checks.outerIdentity, checks.electronSignature, checks.electronIdentity].every(value => value === '通过'))
    observations.push('ad-hoc 内测签名通过，未做 Apple Developer ID 商业签名/公证（正式对外发布待配置证书）');
  const failed = Object.values(checks).includes('失败') || (mode === 'release' && Object.values(checks).includes('拒绝'));
  return { status: failed ? '失败' : installation, checks, observation: observations.join('。') };
}

export const launcherWindowQuery = `
ObjC.import('CoreGraphics');
function run(args) {
  const list = $.CGWindowListCopyWindowInfo(1, 0);
  let rows;
  if (list) {
    try { rows = ObjC.deepUnwrap(ObjC.castRefToObject(list)); }
    catch { return JSON.stringify({ available: false }); }
  }
  if (!Array.isArray(rows) || (rows.length && !rows.some(row => row && typeof row.kCGWindowOwnerPID === 'number'))) {
    return JSON.stringify({ available: false });
  }
  const windows = rows.filter(row => row && row.kCGWindowOwnerPID === Number(args[0]) && row.kCGWindowLayer === 0)
    .map(row => row.kCGWindowNumber);
  return JSON.stringify({ available: true, populated: rows.length > 0, windows });
}`;

// The shipped launcher intentionally clears T011_SMOKE. Verify its own visible
// window by PID, then exercise the installed Electron's did-finish-load receipt separately.
async function observeLauncher(log, scratch, { launcher, appRoot }) {
  const errFile = path.join(scratch, 'launcher.stderr');
  const fd = await fs.open(errFile, 'wx', 0o600);
  const child = spawn(launcher, [], { cwd: appRoot, env: cleanAppEnv(), detached: true, stdio: ['ignore', 'ignore', fd.fd] });
  let exited = false;
  const closed = new Promise((accept, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => { exited = true; accept({ code, signal }); });
  });
  await new Promise((accept, reject) => { child.once('spawn', accept); child.once('error', reject); }).catch(async error => {
    await closed.catch(() => undefined);
    throw error;
  }).finally(() => fd.close());
  try {
    const deadline = Date.now() + 30_000;
    let sawSessionWindow = false;
    while (!exited && Date.now() < deadline) {
      const probe = command('/usr/bin/osascript', ['-l', 'JavaScript', '-e', launcherWindowQuery, String(child.pid)], { timeout: 5000 });
      if (probe.exit !== 0) { log('CGWindowList', probe); throw new Error('无法读取 WindowServer 窗口 ' + (probe.stderr || probe.error)); }
      const { available, populated, windows } = JSON.parse(probe.stdout);
      if (!available) throw Object.assign(new Error('当前会话无法读取 WindowServer 窗口表'), { blocked: true });
      sawSessionWindow ||= populated;
      if (windows.length) { log('外层启动器的可见窗口', { pid: child.pid, windows }); return; }
      await delay(450);
    }
    if (!exited && !sawSessionWindow) throw Object.assign(new Error('观测期内 WindowServer 窗口表始终为空'), { blocked: true });
    throw new Error(exited ? '外层启动器提前退出' : '等待可见窗口超时');
  } finally {
    if (!exited) child.kill('SIGTERM');
    const timer = setTimeout(() => { if (!exited) child.kill('SIGKILL'); }, 4000);
    try {
      const outcome = await closed;
      log('外层启动器退出', { ...outcome, stderr: (await fs.readFile(errFile, 'utf8')).slice(-4096) });
    } finally { clearTimeout(timer); }
  }
}

function smoke(log, { electron, appRoot }) {
  const r = checkedCommand(log, electron, [appRoot], { cwd: appRoot, env: cleanAppEnv({ T011_SMOKE: '1' }), timeout: 40_000, killSignal: 'SIGKILL' });
  ensure(r.stdout.split(/\r?\n/u).some(line => {
    if (!line.startsWith('{')) return false;
    const event = JSON.parse(line);
    return event.event === 't01.1-ready' && event.mode === 'production';
  }), '未收到 t01.1-ready / production');
}

async function liveRenderer(electronApi, evidence, appRoot) {
  // Register before importing the unmodified production main entry.
  const loaded = new Promise((accept, reject) => electronApi.app.once('web-contents-created', (_event, web) => {
    evidence('窗口已创建', {});
    web.once('render-process-gone', (_e, detail) => reject(new Error('渲染进程退出 ' + detail.reason)));
    web.once('did-fail-load', (_e, code, description) => reject(new Error(String(code) + ' ' + description)));
    web.once('did-finish-load', async () => {
      try {
        ensure(web.getURL() === pathToFileURL(path.join(appRoot, 'out/renderer/index.html')).href, '窗口未加载安装包内页面');
        evidence('安装包内页面已加载', {});
        const end = Date.now() + 8000;
        do {
          const dom = await web.executeJavaScript("({title:document.title,lang:document.documentElement.lang,hasChinese:/[\\u3400-\\u9fff]/.test(document.querySelector('#root')?.innerText||'')})");
          if (dom.hasChinese) { ensure(dom.lang === 'zh-CN' && /[\u3400-\u9fff]/u.test(dom.title), '窗口语言或标题异常'); accept(dom); return; }
          await delay(150);
        } while (Date.now() < end);
        throw new Error('页面加载后未读到中文界面');
      } catch (error) { reject(error); }
    });
  }));
  await import(pathToFileURL(path.join(appRoot, 'out/main/index.js')).href);
  return loaded;
}

export async function installedWorkerEntry() {
  const jobDir = process.env.MACOS_VERIFY_JOB;
  const args = JSON.parse(await fs.readFile(path.join(jobDir, 'job.json'), 'utf8'));
  const { appRoot } = installationPaths(args.bundleName);
  const evidence = (stage, detail) => appendFileSync(path.join(jobDir, 'events.jsonl'),
    JSON.stringify({ stage, detail }) + '\n', { mode: 0o600 });
  let reply, app;
  try {
    const ctx = { ...args, appRoot, workspaceRoot, evidence };
    let value;
    if (args.mode === 'window') {
      const electronApi = await import('electron');
      app = electronApi.app;
      app.setAppPath(appRoot);
      evidence('窗口入口已启动', { electron: process.versions.electron, appReady: app.isReady() });
      await app.whenReady();
      evidence('Electron 已就绪', {});
      value = await liveRenderer(electronApi, evidence, appRoot);
    } else {
      ensure(process.env.ELECTRON_RUN_AS_NODE === '1' && process.versions.electron, '后台检查需要安装包内的 Electron Node 运行时');
      evidence('后台验收入口', { executable: process.execPath, electron: process.versions.electron, node: process.versions.node,
        mode: 'Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。' });
      value = args.mode === 'vault' ? await runInstalledVault(ctx) : await runInstalledCase(ctx);
    }
    reply = { ok: true, value };
  } catch (error) { reply = { ok: false, error: reason(error) }; }
  await fs.writeFile(path.join(jobDir, 'result.json'), JSON.stringify(reply), { mode: 0o600, flag: 'wx' });
  if (app) app.exit(reply.ok ? 0 : 1);
  else process.exitCode = reply.ok ? 0 : 1;
}

export function workerEntrySource(ui, moduleUrl = import.meta.url) {
  // Electron emits ready after the ESM entry finishes evaluating.
  return 'import { installedWorkerEntry } from ' + JSON.stringify(moduleUrl) + ';\n' +
    (ui ? 'installedWorkerEntry().catch(() => process.exit(1));\n' : 'await installedWorkerEntry();\n');
}

async function worker(mode, state, log, timeout = 60_000) {
  const { appRoot, electron, bundleName } = state.layout;
  const ui = mode === 'window';
  const dir = await fs.mkdtemp(path.join(state.scratch, mode + '-'));
  await fs.writeFile(path.join(dir, 'job.json'), JSON.stringify({ mode, bundleName, scratch: state.scratch, workspaceId: state.workspaceId }), { mode: 0o600 });
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'dmg-acceptance', version: '0.1.0', type: 'module', main: 'entry.mjs' }));
  await fs.writeFile(path.join(dir, 'entry.mjs'), workerEntrySource(ui));
  const env = cleanAppEnv({ MACOS_VERIFY_JOB: dir, ...(!ui && { ELECTRON_RUN_AS_NODE: '1' }) });
  const events = path.join(dir, 'events.jsonl');
  let reported = 0;
  async function checkpointEvents() {
    if (await missing(events)) return;
    // A writer can be partway through its final UTF-8 line. Only consume lines
    // with a newline, then read again on the next poll or on process exit.
    const lines = (await fs.readFile(events, 'utf8')).split('\n').slice(0, -1);
    if (reported < lines.length) {
      for (const line of lines.slice(reported)) {
        const event = JSON.parse(line);
        log(event.stage, event.detail);
      }
      reported = lines.length;
      await state.checkpoint();
    }
  }
  const child = spawn(electron, [ui ? dir : path.join(dir, 'entry.mjs')], { cwd: appRoot, env, detached: true,
    stdio: ['ignore', 'ignore', mode === 'vault' ? 'ignore' : 'pipe'] });
  let stderrBytes = 0, done = false, timedOut = false;
  child.stderr?.on('data', buf => { stderrBytes += buf.length; });
  const finished = new Promise(resolve => {
    child.once('error', error => { done = true; resolve({ exit: null, error: reason(error) }); });
    child.once('exit', (exit, signal) => { done = true; resolve({ exit, signal }); });
  });
  const killGroup = () => {
    if (child.pid && !done) {
      try { process.kill(-child.pid, 'SIGKILL'); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  };
  const deadline = Date.now() + timeout;
  let r;
  try {
    while (!done) {
      if (Date.now() >= deadline) { timedOut = true; killGroup(); break; }
      await Promise.race([finished, delay(1000, null, { ref: false })]);
      await checkpointEvents();
    }
    r = await finished;
    if (timedOut) r.error = 'ETIMEDOUT ' + mode + ' (' + timeout + 'ms)';
    await checkpointEvents();
  } finally {
    killGroup();
    child.stderr?.destroy();
  }
  // Only explicit evidence goes into reports. Neither stdout nor stderr from a
  // secret-bearing process is a reporting channel.
  const resultFile = path.join(dir, 'result.json');
  const reply = await missing(resultFile) ? null : JSON.parse(await fs.readFile(resultFile, 'utf8'));
  log('安装内 Electron / ' + mode, { exit: r.exit, signal: r.signal, error: r.error,
    ...(mode !== 'vault' && r.exit !== 0 && { stderrBytes }) });
  ensure(reply?.ok && r.exit === 0 && !r.error, reply?.error || r.error || ('Electron ' + mode + ' 无成功回执，退出 ' + (r.signal ?? r.exit)));
  return reply.value;
}

async function digestTree(root) {
  const digest = crypto.createHash('sha256');
  let files = 0, directories = 0;
  async function visit(rel) {
    const file = path.join(root, rel);
    const stat = await fs.lstat(file);
    const head = [rel, stat.mode & 0o7777];
    if (stat.isDirectory()) {
      directories++;
      digest.update(JSON.stringify([...head, 'directory']) + '\n');
      for (const entry of (await fs.readdir(file)).sort()) await visit(path.join(rel, entry));
    } else if (stat.isFile()) {
      files++;
      digest.update(JSON.stringify([...head, 'file', stat.size, await hashFile(file)]) + '\n');
    } else if (stat.isSymbolicLink()) {
      digest.update(JSON.stringify([...head, 'link', await fs.readlink(file)]) + '\n');
    } else throw new Error('工作区含未支持的文件类型');
  }
  ensure((await fs.lstat(root)).isDirectory(), '工作区根目录不存在或类型异常');
  await visit('');
  return { sha256: digest.digest('hex'), files, directories };
}

async function waitForAppExit(log, contents) {
  let pids;
  for (let attempt = 0; attempt < 20; attempt++) {
    const ps = command('/bin/ps', ['-axww', '-o', 'pid=,command=']);
    ensure(ps.exit === 0, '无法枚举进程 ' + (ps.error || ps.stderr));
    pids = ps.stdout.split('\n').filter(line => line.includes(contents + '/')).map(line => Number.parseInt(line.trim(), 10));
    if (!pids.length) { log('卸载前安装目录下的运行进程', { pids }); return; }
    await delay(350);
  }
  log('安装目录仍有关联进程', { pids });
  throw new Error('仍有应用进程，停止卸载');
}

async function reinstall(state, opts, log) {
  const { appBundle, contents } = state.layout;
  const before = await worker('snapshot', state, log);
  ensure(before.workspaceId === state.workspaceId && Number.isInteger(before.materialCount) && before.materialCount >= 0 && before.review != null,
    '产品未返回可比较的原案身份、材料数量及复核结果');
  log('卸载前原案', before);
  await waitForAppExit(log, contents);
  const original = await digestTree(workspaceRoot);
  log('卸载前工作区树', original);
  ensure(await fs.realpath(appBundle) === appBundle && (await fs.lstat(appBundle, { bigint: true })).ino === state.installedInode,
    '已安装应用身份变化，停止卸载');
  manifestCheck(log, appBundle, opts.expected, '业务验收后、卸载前');
  if (state.strictSignaturePassed) {
    checkedCommand(log, '/usr/bin/codesign', ['--verify', '--deep', '--strict', appBundle], { timeout: 180_000 });
  }
  await fs.rm(appBundle, { recursive: true });
  ensure(await missing(appBundle), '卸载后应用仍存在');
  const preserved = await digestTree(workspaceRoot);
  log('仅删除应用后', { appAbsent: true, workspaces: preserved });
  ensure(isDeepStrictEqual(original, preserved), '卸载改变了工作区目录树');

  const sameDmg = await hashFile(opts.dmg);
  log('重装前再次读取同一 DMG', { sha256: sameDmg });
  ensure(sameDmg === opts.expected, '重装前 DMG 内容已改变');
  state.layout = await attachAndInstall(opts.dmg, state.scratch, log, sameDmg);
  const installedTree = await digestTree(workspaceRoot);
  log('重装后、重开前工作区树', installedTree);
  ensure(isDeepStrictEqual(original, installedTree), '重装改变了工作区目录树');
  const after = await worker('snapshot', state, log);
  log('从重装应用重开后的原案', after);
  ensure(isDeepStrictEqual(before, after), '重开原案后身份、材料数量或复核结果有变化');
  const observation = '已重开原案 ' + after.workspaceId + '，材料 ' + after.materialCount + ' 份；复核状态为「' +
    after.review.state + '」。卸载和重装均保留了工作区目录树 SHA-256。';
  if (after.materialCount === 0 || after.review.state !== '已有复核结果')
    return { status: '受阻', observation: observation + ' 未产生可供卸载前后比对的材料或复核结果。' };
  return observation + ' 复核快照摘要及决定统计一致。';
}

function reportMd(r) {
  const escape = value => String(value ?? '未取得').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('|', '&#124;').replace(/\r?\n/gu, '<br>');
  const lines = ['# macOS DMG 真机验收', '',
    'Mac 芯片 ' + escape(r.host.chip) + '（' + escape(r.host.architecture) + '）',
    '', 'macOS ' + escape(r.host.macOS), '', 'DMG 实测 SHA-256 ' + escape(r.dmg.sha256), '',
    'DMG 预期 SHA-256 ' + escape(r.dmg.expectedSha256) + '，文件大小 ' + escape(r.dmg.bytes) + ' 字节。', '',
    '构建 run ' + escape(r.source.buildRun) + '，artifact ' + escape(r.source.artifactId) + '，验收 run ' + escape(r.source.verifyRun) + '。', '',
    '签名验收模式 ' + escape(r.signingMode) + '。', '',
    r.networkBoundary, '', '| 测试项 | 通过／失败／受阻 | 实际现象 | 证据 |', '| --- | --- | --- | --- |'];
  for (const row of r.items) {
    const evidence = row.evidence.length ? 'report.json 第 ' + row.id + ' 项（' + row.evidence.length + ' 条）' : '前置条件见实际现象';
    lines.push('| ' + row.id + '. ' + row.name + ' | ' + row.status + ' | ' + escape(row.observation) + ' | ' + evidence + ' |');
  }
  for (const row of r.items.filter(item => item.evidence.length)) {
    lines.push('', '### ' + row.id + '. ' + row.name, '', '<details><summary>查看测量记录与系统输出</summary>', '', '<pre>');
    for (const event of row.evidence) {
      lines.push(escape(event.stage) + '\n' + escape(JSON.stringify(event.detail, null, 2)).replaceAll('<br>', '\n') + '\n');
    }
    lines.push('</pre>', '', '</details>');
  }
  return lines.join('\n') + '\n';
}

async function verify(opts) {
  const report = { schemaVersion: 1, startedAt: new Date().toISOString(), source: { artifactId: process.env.ARTIFACT_ID ?? null,
    buildRun: process.env.SOURCE_RUN_ID ?? null, buildCommit: process.env.SOURCE_HEAD_SHA ?? null,
    verifyRun: process.env.GITHUB_RUN_ID ?? null, attempt: process.env.GITHUB_RUN_ATTEMPT ?? null },
    signingMode: process.env.SIGNING_MODE ?? 'adhoc',
    host: { chip: null, architecture: null, macOS: null }, dmg: { expectedSha256: opts.expected, sha256: null, bytes: null },
    networkBoundary, items: stageNames.map((name, i) => ({ id: i + 1, name, status: '受阻', observation: '尚未执行', evidence: [] })) };
  await fs.mkdir(opts.dir, { recursive: true, mode: 0o700 });
  const checkpoint = async () => {
    for (const [name, data] of [['report.json', JSON.stringify(report, null, 2) + '\n'], ['summary.md', reportMd(report)]]) {
      const dest = path.join(opts.dir, name);
      await fs.writeFile(dest + '.tmp', data, { mode: 0o600 });
      await fs.rename(dest + '.tmp', dest);
    }
  };
  async function item(id, action) {
    const row = report.items[id - 1];
    row.observation = '已开始，本阶段尚未取得最终回执';
    await checkpoint();
    const log = (stage, detail) => row.evidence.push({ stage, detail });
    try {
      const result = await action(log);
      if (typeof result === 'string') Object.assign(row, { status: '通过', observation: result });
      else {
        ensure(['通过', '失败', '受阻'].includes(result.status) && result.observation, '无效的验收结果');
        Object.assign(row, { status: result.status, observation: result.observation });
      }
    } catch (error) {
      row.status = '失败';
      row.observation = reason(error);
      log('失败', { error: row.observation });
    }
    await checkpoint();
    return row;
  }
  const state = { scratch: null, workspaceId: null, installedInode: null, verified: false, checkpoint };
  const blocked = why => ({ status: '受阻', observation: why });
  try {
    const gate = await item(1, async log => {
      for (const [field, program, args] of [['chip', '/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string']],
        ['architecture', '/usr/bin/uname', ['-m']], ['macOS', '/usr/bin/sw_vers', []]]) {
        const r = command(program, args);
        log(field, r);
        if (r.exit === 0) report.host[field] = r.stdout.trim();
      }
      if (process.env.DOWNLOAD_FAILURE) throw new Error('产物获取失败 ' + process.env.DOWNLOAD_FAILURE);
      const stat = await fs.stat(opts.dmg);
      ensure(stat.isFile(), 'DMG 输入须为普通文件');
      report.dmg.bytes = stat.size;
      report.dmg.sha256 = await hashFile(opts.dmg);
      log('DMG 字节计量', { ...report.dmg });
      ensure(/^[a-f0-9]{64}$/u.test(opts.expected) && report.dmg.sha256 === opts.expected, 'DMG SHA-256 不匹配，停止安装');
      if (process.platform !== 'darwin' || report.host.architecture !== 'arm64' || !report.host.chip || !/^ProductVersion:\s*15(?:[.\s]|$)/mu.test(report.host.macOS ?? '')) {
        return blocked('DMG 摘要一致，未取得 Apple Silicon / macOS 15 真机环境');
      }
      return '实测 SHA-256 与指定值一致，已记录芯片、架构、系统版本及文件大小。';
    });
    if (gate.status !== '通过') {
      for (const row of report.items.slice(1)) row.observation = '第 1 项未通过。' + gate.observation;
      return;
    }
    state.scratch = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'dmg-accept-')));
    await item(2, async log => {
      const mode = report.signingMode, teamId = process.env.APPLE_TEAM_ID;
      validateSigningMode(mode, teamId);
      state.layout = await attachAndInstall(opts.dmg, state.scratch, log, report.dmg.sha256);
      const { appBundle } = state.layout;
      state.installedInode = (await fs.lstat(appBundle, { bigint: true })).ino;
      state.verified = true;
      const functions = { 安装: { status: '通过' } };
      async function check(name, fn) {
        try { await fn(); functions[name] = { status: '通过' }; }
        catch (error) {
          functions[name] = { status: error.blocked ? '受阻' : '失败', error: reason(error) };
        }
        log(name, functions[name]);
      }
      const session = command('/bin/launchctl', ['print', 'gui/' + process.getuid()], { stdio: ['ignore', 'ignore', 'pipe'] });
      log('窗口 GUI 会话', { exit: session.exit, signal: session.signal });
      if (session.exit === 0) {
        await check('外层入口', () => observeLauncher(log, state.scratch, state.layout));
        await check('生产窗口就绪', () => smoke(log, state.layout));
        await check('中文页面', async () => log('实际窗口 DOM', await worker('window', state, log)));
      } else {
        for (const name of ['外层入口', '生产窗口就绪', '中文页面']) functions[name] = { status: '受阻', error: '无法访问当前用户的 GUI 会话' };
      }
      await check('创建合成案件', async () => {
        const result = await worker('create', state, log);
        ensure(typeof result?.workspaceId === 'string' && result.workspaceId.length, '新建案件未返回 workspaceId');
        state.workspaceId = result.workspaceId;
        log('新建案件', result);
      });
      const assessment = assessInstallation(functions, { mode, teamId, appBundle, dmg: opts.dmg, log });
      state.strictSignaturePassed = assessment.checks.outerSignature === '通过';
      log('安装功能与签名分项结果', assessment.checks);
      return assessment;
    });
    const noCase = state.verified ? '第 2 项未能创建可重开的合成案件' : '未取得已安装并通过清单校验的应用';
    await item(3, async log => {
      if (!state.workspaceId) return blocked(noCase);
      const result = await worker('exercise', state, log, 420_000);
      log('合成材料实测', result);
      if (result.status) return result;
      return '已核对离线 OCR 文本、真实扫描复核、发布文书中的逐项替换及 POSIX 权限。';
    });
    await item(4, log => state.verified ? worker('vault', state, log, 300_000) : blocked(noCase));
    await item(5, log => state.workspaceId ? reinstall(state, opts, log) : blocked(noCase));
  } catch (error) {
    for (const row of report.items.filter(it => it.observation === '尚未执行')) row.observation = '执行环境发生错误 ' + reason(error);
    report.executionError = reason(error);
  } finally {
    report.finishedAt = new Date().toISOString();
    await checkpoint();
    process.exitCode = !report.executionError && report.items.every(row => row.status === '通过') ? 0 : 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({ options: { dmg: { type: 'string' }, 'expected-sha256': { type: 'string' }, 'report-dir': { type: 'string' } } });
  ensure(values.dmg && values['expected-sha256'] !== undefined && values['report-dir'], '用法 --dmg <path> --expected-sha256 <hex> --report-dir <dir>');
  await verify({ dmg: path.resolve(values.dmg), expected: values['expected-sha256'].toLowerCase(), dir: path.resolve(values['report-dir']) });
}

// The shipped Rollup chunk has private main-process bindings (not separate .ts
// modules). Expose these bindings to this Electron acceptance process only.
// Keep the original module URL so every native binary resolves inside the app.
async function installedCaseApi(appRoot, evidence) {
  const chunks = path.join(appRoot, 'out/main/chunks');
  const names = (await fs.readdir(chunks)).filter(name => /^window-[^/]+\.js$/u.test(name));
  if (names.length !== 1) throw new Error('无法唯一定位已安装的窗口模块');
  const chunk = path.join(chunks, names[0]);
  const source = await fs.readFile(chunk, 'utf8');
  const url = pathToFileURL(chunk).href;
  const bindings = [
    'WorkspaceStore', 'nativeCaseChannel', 'nativeReleaseChannel', 'importSelected', 'listImports',
    'MineruService', 'MineruOcrService', 'DocumentRoutingService', 'NativePathBroker', 'RouteRecordStore',
    'canonicalJson', 'decisionTrailDigest', 'reviewContextDigest', 'readinessPreviewDigest',
    'sensitiveCategoryCatalog', 'runReleaseAuditVerify', 'mineruDiagnosticPayloadSchema',
  ];
  const { registerHooks } = await import('node:module');
  // The packaged backend shares a chunk with the window. Node mode has no
  // Electron UI module. Every UI operation here throws, so backend tests can
  // run without WindowServer and can never report a simulated GUI operation.
  const unavailableUi = "const deny = () => { throw new Error('GUI operation in backend-only acceptance'); }; " +
    "const ui = new Proxy(deny, { get: deny, construct: deny, apply: deny }); " +
    "export { ui as app, ui as dialog, ui as clipboard, ui as BrowserWindow };";
  const hook = registerHooks({ resolve(specifier, context, next) {
    if (specifier === 'electron' && context.parentURL === url &&
        (!process.versions.electron || process.env.ELECTRON_RUN_AS_NODE === '1'))
      return { url: 'data:text/javascript,' + encodeURIComponent(unavailableUi), shortCircuit: true };
    return next(specifier, context);
  }, load(specifier, context, next) {
    if (specifier !== url) return next(specifier, context);
    return { format: 'module', shortCircuit: true,
      source: source + '\nexport const dmgAcceptanceBindings = { ' + bindings.join(', ') + ' };\n' };
  } });
  try {
    const api = (await import(url)).dmgAcceptanceBindings;
    await evidence('安装包白盒接线', { chunk: names[0], sha256: caseHash(source),
      method: '只在验收进程内增加固定导出声明，调用原始实现' });
    return api;
  } finally { hook.deregister(); }
}

function caseHash(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

async function openInstalledContext({ appRoot, workspaceRoot, scratch, workspaceId, collectSecret, evidence }) {
  const api = await installedCaseApi(appRoot, evidence);
  const version = JSON.parse(await fs.readFile(path.join(appRoot, 'package.json'), 'utf8')).version;
  const store = new api.WorkspaceStore(workspaceRoot, version);
  const roots = { installRoot: appRoot, recoveryRoot: path.join(await fs.realpath(scratch), 'engine-recovery') };
  await fs.mkdir(roots.recoveryRoot, { recursive: true, mode: 0o700 });
  const scan = { onDiagnostic: undefined };
  const channel = api.nativeCaseChannel(store, { ...roots, scanTimeoutMs: 120000, collectSecret,
    onScanDiagnostic: (source, payload) => scan.onDiagnostic?.(source, payload) });
  const release = api.nativeReleaseChannel(store, channel, roots);
  const workspace = workspaceId ? await store.open(workspaceId) : null;
  if (workspace) {
    const switched = await channel.session.switchTo(workspaceId, { prepare: id => channel.controller.refresh(id) });
    if (!switched.ok) throw caseFailureAt('打开已登记案件', switched.code);
  }
  return { api, store, channel, release, roots, workspace, workspaceId, evidence, scan, profileWitnesses: new Map(), async close() {
    if (!await channel.session.reclaimAll()) throw caseFailureAt('退出案件引擎', 'ISOLATION_REQUIRED');
  } };
}

function caseFailureAt(stage, code) {
  return Object.assign(new Error(stage + ' / ' + code), { stage, code });
}

async function caseRequest(ctx, controller, action, fields = {}) {
  const reply = await controller.handle({ protocolVersion: 1, requestId: crypto.randomUUID(),
    workspaceId: ctx.workspaceId, action, ...fields }, () => true);
  if (!reply.ok) throw caseFailureAt(action, reply.error.code);
  return reply.result;
}

function askCase(ctx, action, fields = {}) {
  return caseRequest(ctx, ctx.channel.controller, action, fields);
}

const syntheticValues = Object.freeze({ name: '张测试', phone: '13800138000',
  id_card: '110105199001011232', email: 'ops@example.com' });

export async function verifySyntheticExport(ocrText, rows, text, fileFacts, evidence) {
  const checks = Object.entries(syntheticValues).map(([category, raw]) => {
    const hit = rows.find(row => row.categoryId === category && row.text === raw);
    return { category, recognized: ocrText.includes(raw),
      detected: !!hit, originalAbsent: !text.includes(raw),
      replacementPresent: !!hit?.suggestedToken && text.includes(hit.suggestedToken) };
  });
  await evidence('导出逐项回读', { ...fileFacts, checks });
  if (!checks.every(item => item.recognized && item.detected && item.originalAbsent && item.replacementPresent))
    throw caseFailureAt('导出字段对照', 'REPLACEMENT_NOT_VERIFIED');
}

async function createScannedFixture(appRoot, scratch) {
  const python = path.join(appRoot, '.runtime/python/bin/python3');
  const pdf = path.join(await fs.realpath(scratch), '合成扫描件.pdf');
  // Pillow rasterizes every glyph first. PDFium independently counts text
  // characters and image objects in the resulting PDF before it can be imported.
  const script = `from pathlib import Path
import sys, json
from PIL import Image, ImageDraw, ImageFont
import pypdfium2 as pdfium
from pypdfium2 import raw
values = json.loads(sys.argv[2])
image = Image.new("RGB", (1500, 700), "white")
draw = ImageDraw.Draw(image)
fonts = ["/System/Library/Fonts/PingFang.ttc", "/System/Library/Fonts/STHeiti Medium.ttc",
         "/System/Library/Fonts/Hiragino Sans GB.ttc", "/Library/Fonts/Arial Unicode.ttf"]
fontpath = next((p for p in fonts if Path(p).is_file()), None)
font = ImageFont.truetype(fontpath, 51) if fontpath else ImageFont.load_default(size=51)
if fontpath:
    draw.text((70, 40), "姓名：" + values["name"], font=font, fill="black")
else:
    # Regular brushless outlines of 张、测、试 on a 16 x 16 grid.
    glyphs = [[[(1,2),(6,2),(6,6),(2,6),(1,10),(6,10),(5,15),(3,15)],[(9,1),(9,15),(12,13)],[(7,8),(15,8)],[(14,2),(10,6)],[(10,8),(12,12),(15,15)]],
              [[(1,2),(3,4)],[(1,6),(3,7)],[(1,14),(4,10)],[(5,11),(5,2),(10,2),(10,11)],[(8,4),(8,10),(5,15)],[(9,11),(11,14)],[(12,3),(12,11)],[(15,1),(15,15),(13,15)]],
              [[(1,2),(3,4)],[(1,6),(4,6),(4,14),(7,11)],[(6,5),(15,5)],[(7,8),(11,8)],[(9,8),(9,13)],[(6,14),(12,12)],[(11,1),(12,8),(13,12),(15,15),(15,12)],[(13,1),(15,3)]]]
    for i, glyph in enumerate(glyphs):
        for stroke in glyph:
            draw.line([(70 + 63*i + x*3.5, 45 + y*3.5) for x,y in stroke], fill="black", width=4)
for i, (label, key) in enumerate([("Mobile", "phone"), ("ID", "id_card"), ("Email", "email")]):
    draw.text((70, 190 + i*135), label + ":  " + values[key], font=font, fill="black")
image.save(sys.argv[1], "PDF", resolution=145, quality=98)
with pdfium.PdfDocument(sys.argv[1]) as doc:
    assert len(doc) == 1
    page = doc[0]
    text = page.get_textpage()
    chars = text.count_chars()
    images = len(list(page.get_objects(filter=[raw.FPDF_PAGEOBJ_IMAGE])))
    if chars != 0 or images < 1: raise ValueError("fixture is not image-only")
    print(json.dumps(dict(pages=len(doc), textCharacters=chars, imageObjects=images,
                          font=Path(fontpath).name if fontpath else "bitmap")))
`;
  const run = spawnSync(python, ['-I', '-B', '-c', script, pdf, JSON.stringify(syntheticValues)],
    { cwd: appRoot, encoding: 'utf8', timeout: 30000, maxBuffer: 256 * 1024 });
  if (run.error) throw run.error;
  if (run.status !== 0) throw caseFailureAt('生成纯图像 PDF', run.stderr.trim() || String(run.signal ?? run.status));
  return { pdf, facts: { ...JSON.parse(run.stdout), sha256: caseHash(await fs.readFile(pdf)) } };
}

async function inspectWorkerProfile(directory, host, seen, evidence) {
  let entries;
  try { entries = await fs.readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const prefix = host === 'MineruHost' ? 'mac-job-mineru-' : 'mac-job-stdio-';
  for (const entry of entries.filter(item => item.isDirectory() && item.name.startsWith(prefix))) {
    const profile = path.join(directory, entry.name, 'worker.sb');
    if (seen.has(profile)) continue;
    let text;
    try { text = await fs.readFile(profile, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (!text.length) continue;
    const networkDenied = /^\s*\(deny network\*\)\s*$/mu.test(text);
    await evidence('实测 worker.sb', { host, sha256: caseHash(text), networkDenied });
    seen.set(profile, networkDenied);
  }
}

function workerDiagnosticReporter(api, evidence, label, summary) {
  const recorded = new Set();
  return (source, payload) => {
    if (!['main', 'native', 'worker'].includes(source)) return;
    const parsed = api.mineruDiagnosticPayloadSchema.safeParse(payload);
    if (!parsed.success) return;
    const { phase, outcome, code, elapsedMs, pid, exitCode, stderrBytes, terminalState, errno, osError, count } = parsed.data;
    // Keep each reached progress milestone, even if the native library dies before its next frame.
    const percent = phase === 'worker-progress' && count >= 0 && count <= 100 ? count : null;
    const event = [source, phase, outcome, code, percent].join('/');
    if (recorded.has(event)) return;
    recorded.add(event);
    if (percent !== null) summary.lastProgressPercent = percent;
    if (outcome === 'failed') summary.firstFailure ??= { source, phase, code };
    if (phase === 'exited') Object.assign(summary, { exitCode, stderrBytes, terminalState });
    evidence(label + ' / worker 诊断', { source, phase, outcome, code, elapsedMs, pid, exitCode, stderrBytes,
      terminalState, errno, osError, count });
  };
}

export async function observeWorker(ctx, host, root, label, task) {
  const seen = new Map();
  let done = false;
  const observer = (async () => {
    do {
      await inspectWorkerProfile(root, host, seen, ctx.evidence);
      if (!done) await new Promise(resolve => setTimeout(resolve, 40));
    } while (!done);
  })();
  // Consume both outcomes even if one fails while the worker is still running.
  const summary = {};
  const note = workerDiagnosticReporter(ctx.api, ctx.evidence, label, summary);
  if (host === 'SidecarHost') ctx.scan.onDiagnostic = note;
  const results = await Promise.allSettled([Promise.resolve().then(() => task(note)).finally(() => {
    done = true;
    if (host === 'SidecarHost') ctx.scan.onDiagnostic = undefined;
  }), observer]);
  await ctx.evidence(label + ' / 网络隔离取证', { host, observed: seen.size,
    denyNetwork: seen.size ? [...seen.values()].every(Boolean) : null });
  if (results.some(result => result.status === 'rejected')) {
    const failures = results.flatMap((result, index) => {
      if (result.status === 'fulfilled') return [];
      const parsed = ctx.api.mineruDiagnosticPayloadSchema.shape.code.safeParse(result.reason?.code);
      return [{ stage: index === 0 ? 'operation' : 'profile-observer', code: parsed.success ? parsed.data ?? 'UNKNOWN_CODE' : 'UNKNOWN_CODE' }];
    });
    // Darwin's fixed early exits in mineru_worker.py. Other exits retain their numeric status.
    if (host === 'MineruHost' && summary.terminalState === 'none' && summary.stderrBytes === 0) {
      const stage = { 80: 'arguments', 81: 'first-request', 82: 'worker-main',
        83: 'protocol-output', 84: 'control-input' }[summary.exitCode];
      if (stage) summary.bootstrapStage = stage;
    }
    await ctx.evidence(label + ' / 阶段失败', { host, failures, worker: summary });
    const error = caseFailureAt(label, failures[0].code);
    if (summary.firstFailure) error.message += '，首个失败阶段 ' + summary.firstFailure.phase;
    if (summary.exitCode != null) error.message += '，worker 退出码 ' + summary.exitCode;
    if (summary.bootstrapStage) error.message += '（' + summary.bootstrapStage + '）';
    throw error;
  }
  if ([...seen.values()].includes(false)) throw caseFailureAt(label, 'WORKER_PROFILE_WITHOUT_NETWORK_DENY');
  ctx.profileWitnesses.set(label, seen.size > 0);
  return results[0].value;
}

async function measurePrivatePath(target, label, expectedMode) {
  const observed = spawnSync('/usr/bin/stat', ['-f', '%Op %Su:%Sg', target], { encoding: 'utf8', timeout: 10000 });
  if (observed.error) throw observed.error;
  if (observed.status !== 0) throw caseFailureAt('stat ' + label, observed.stderr.trim() || String(observed.status));
  const raw = observed.stdout.trim();
  const info = await fs.lstat(target);
  const bits = Number.parseInt(raw.split(/\s+/u)[0], 8) & 0o7777;
  return { label, raw, expected: expectedMode.toString(8).padStart(4, '0'),
    matches: (expectedMode === 0o700 ? info.isDirectory() : info.isFile()) &&
      info.uid === process.getuid() && bits === expectedMode };
}

export async function verifyPublishedScanImage(root, entries, page) {
  const assets = entries.filter(entry => entry.path.startsWith('assets/'));
  const expected = 'assets/' + page.sha256 + '.png';
  if (assets.length !== 1 || assets[0].path !== expected ||
      assets[0].digest !== page.sha256 || assets[0].byteSize !== page.bytes)
    throw caseFailureAt('发布扫描页回读', 'SAFE_IMAGE_MISMATCH');
  const file = path.join(root, expected);
  if (await hashFile(file) !== page.sha256 || (await fs.stat(file)).size !== page.bytes)
    throw caseFailureAt('发布扫描页回读', 'SAFE_IMAGE_MISMATCH');
  return file;
}

async function inspectCaseSnapshot(ctx) {
  const imported = await ctx.api.listImports(ctx.store, ctx.workspaceId);
  const { receipt, stale } = await askCase(ctx, 'scan.receipt');
  let review;
  if (!receipt) {
    // A genuinely empty/failed case can still test uninstall continuity.
    // The product itself attests that no scan receipt exists.
    review = { state: '无扫描收据', stale };
  } else {
    try {
      const snapshot = await askCase(ctx, 'review.snapshot');
      review = { state: '已有复核结果', sha256: caseHash(ctx.api.canonicalJson(snapshot)),
        hits: snapshot.listing.rows.length, decisions: snapshot.decision.stats };
    } catch (error) {
      if (error.code !== 'SENSITIVE_REVIEW_INPUT_INVALID') throw error;
      // A successful scan followed by a refused resolve has a scan receipt
      // but no readable review. Keep that explicit refusal comparable.
      review = { state: '已有扫描收据，复核快照读取被拒绝', code: error.code,
        scanSha256: caseHash(ctx.api.canonicalJson(receipt)), stale };
      await ctx.evidence('复核快照的实际读取结果', review);
    }
  }
  return { workspaceId: ctx.workspace.workspaceId, materialCount: imported.documents.length,
    materials: imported.documents.map(({ materialId, sha256 }) => ({ materialId, sha256 })), review };
}

async function exerciseInstalledCase(ctx, appRoot, workspaceRoot, scratch) {
  const { workspaceId, evidence, api } = ctx;
  const { caseRoot, publishRoot } = await ctx.store.businessContext(workspaceId);
  const fixture = await createScannedFixture(appRoot, scratch);
  await evidence('合成扫描 PDF', fixture.facts);
  const imported = await api.importSelected(ctx.store, workspaceId, [fixture.pdf]);
  await evidence('安全导入', { workspaceId, count: imported.documents.length,
    rejected: imported.lastBatch?.rejected.map(item => item.code) });
  const material = imported.documents.find(item => item.sha256 === fixture.facts.sha256);
  if (!material || imported.documents.length !== 1 || imported.lastBatch?.rejected.length !== 0)
    throw caseFailureAt('导入', 'SYNTHETIC_MATERIAL_NOT_IMPORTED');
  const { materialId } = material;
  const permissions = [];
  for (const [target, label, mode] of [[caseRoot, '案件目录', 0o700],
    [path.join(caseRoot, '00_任务配置/current.json'), '案件配置', 0o600]]) {
    permissions.push(await measurePrivatePath(target, label, mode));
  }
  await evidence('私有案件 POSIX 权限', permissions);
  const broker = new api.NativePathBroker();
  try {
    const checked = await broker.inspect(caseRoot);
    if (!checked.directory) throw caseFailureAt('PathBroker', 'WORKSPACE_NOT_DIRECTORY');
    await evidence('PathBroker', { workspaceId, directory: checked.directory });
  } finally { await broker.close(); }

  const mineruRoot = path.join(workspaceRoot, '.mineru-runtime');
  const runtime = new api.MineruService(appRoot, mineruRoot);
  await evidence('开始 mineru.initialize', { materialId });
  try {
    const ready = await observeWorker(ctx, 'MineruHost', mineruRoot, 'mineru.initialize',
      onDiagnostic => runtime.initialize({ timeoutMs: 150000 }, { onDiagnostic }));
    await evidence('mineru.initialize', ready);
    if (ready.state !== 'ready' || ready.device !== 'cpu') throw caseFailureAt('mineru.initialize', 'NOT_READY');
  } finally { await runtime.close(); }
  const router = new api.DocumentRoutingService(ctx.store, { mineru: new api.MineruOcrService(ctx.store, appRoot) });
  await evidence('开始 mineru.ocr', { materialId });
  try {
    const route = await observeWorker(ctx, 'MineruHost', mineruRoot, 'mineru.ocr',
      () => router.route({ workspaceId, materialId, mode: 'force-mineru', timeoutMs: 240000 }));
    await evidence('mineru.ocr 路由结果', { status: route.status, attempts: route.attempts, failureStage: route.failureStage });
    if (route.status !== 'succeeded' || route.finalEngine !== 'mineru' ||
        !route.attempts.some(attempt => attempt.engineVersion.startsWith('paddleocr-') && attempt.status === 'succeeded'))
      throw caseFailureAt('mineru.ocr', route.errorCode ?? 'PADDLE_OCR_NOT_CONFIRMED');
  } finally { await router.close(); }
  const routed = await new api.RouteRecordStore(ctx.store).parsedTextSource(workspaceId, materialId);
  if (routed?.sourceKind !== 'ocr' || routed.sourceSha256 !== material.sha256)
    throw caseFailureAt('读取 OCR 原始文本', 'SOURCE_BINDING_MISMATCH');
  const ocrText = routed.material.text;
  await evidence('已核验的合成 OCR 文本', { jobId: routed.jobId, characters: ocrText.length, sha256: caseHash(ocrText) });

  const current = await askCase(ctx, 'policy.get');
  const policy = await askCase(ctx, 'policy.set', { expectedPolicyDigest: current.policyDigest,
    policy: { policyVersion: api.sensitiveCategoryCatalog.policyVersion, enabled: Object.keys(syntheticValues) },
    clientToken: crypto.randomUUID() });
  await evidence('开始 sensitive.scan', { materialId });
  await observeWorker(ctx, 'SidecarHost', ctx.roots.recoveryRoot, 'sensitive.scan',
    () => askCase(ctx, 'scan.run', { policyDigest: policy.policyDigest, materialIds: [materialId],
      timeoutMs: 120000, clientToken: crypto.randomUUID() }));
  const scanned = await askCase(ctx, 'scan.receipt');
  if (!scanned.receipt || scanned.stale) throw caseFailureAt('sensitive.scan', 'NO_FRESH_RECEIPT');
  const scanDigest = caseHash(api.canonicalJson(scanned.receipt));
  await evidence('sensitive.scan 已提交', { scanDigest, enabledCategories: scanned.receipt.enabled });
  await askCase(ctx, 'resolve.run', { scanReceiptDigest: scanDigest, clientToken: crypto.randomUUID() });
  const listing = await askCase(ctx, 'review.list');
  const contextDigest = await api.reviewContextDigest(listing);
  const hits = Object.entries(syntheticValues).map(([category, raw]) => ({ category,
    fromOcr: ocrText.includes(raw), identified: listing.rows.some(row => row.categoryId === category && row.text === raw) }));
  await evidence('识别与分组', { findings: listing.rows.length, hits });
  if (!hits.every(hit => hit.fromOcr && hit.identified))
    throw caseFailureAt('识别与分组', 'SYNTHETIC_FIELD_NOT_IDENTIFIED');
  for (const row of listing.rows) {
    const decisions = await askCase(ctx, 'decisions.state');
    await askCase(ctx, 'review.decide', { kind: 'confirm', rowId: row.rowId, actor: 'lawyer-1',
      expectedDecisionDigest: api.decisionTrailDigest(decisions), reviewContextDigest: contextDigest,
      clientToken: crypto.randomUUID() });
  }
  const review = await askCase(ctx, 'review.snapshot');
  await evidence('已提交复核决定', review.decision.stats);
  const finalPlan = await askCase(ctx, 'region.final-plan');
  if (!finalPlan.publishable) throw caseFailureAt('区域计划', 'REGION_PLAN_NOT_PUBLISHABLE');
  const [document] = finalPlan.materials;
  if (finalPlan.materials.length !== 1 || document.documentId !== materialId || document.pages.length !== 1)
    throw caseFailureAt('区域计划', 'SYNTHETIC_PAGE_NOT_BOUND');
  const [page] = document.pages;
  const covered = new Set(page.boxes.flatMap(box => box.rowIds));
  if (!listing.rows.every(row => covered.has(row.rowId))) throw caseFailureAt('区域计划', 'FINDING_WITHOUT_BOX');
  await evidence('区域计划', { width: page.width, height: page.height, boxCount: page.boxes.length, coveredRows: covered.size });
  const rendered = await askCase(ctx, 'region.render', { planDigest: finalPlan.planDigest, clientToken: crypto.randomUUID() });
  const [painted] = rendered.pages;
  if (rendered.planDigest !== finalPlan.planDigest || rendered.pages.length !== 1 ||
      painted.documentId !== materialId || painted.page !== page.page || painted.sourceSha256 !== page.imageSha256 ||
      painted.width !== page.width || painted.height !== page.height || painted.boxCount !== page.boxes.length ||
      painted.changedPixelCount < 1 || painted.outsideChangedPixelCount !== 0 || painted.sha256 === page.imageSha256)
    throw caseFailureAt('区域渲染', 'SAFE_IMAGE_MISMATCH');
  await evidence('区域渲染', { width: painted.width, height: painted.height, sha256: painted.sha256,
    changedPixelCount: painted.changedPixelCount, outsideChangedPixelCount: painted.outsideChangedPixelCount });
  const preview = await askCase(ctx, 'review.preview');
  const expectedPreviewDigest = await api.readinessPreviewDigest(preview, finalPlan.contextDigest);
  if (!preview.publishable) throw caseFailureAt('复核预览', 'PREVIEW_NOT_PUBLISHABLE');
  await askCase(ctx, 'review.confirm-preview', { expectedPreviewDigest, clientToken: crypto.randomUUID() });
  const plan = await caseRequest(ctx, ctx.release.controller, 'release.plan', { expectedPreviewDigest });
  await evidence('发布计划', { publishable: plan.publishable, blockers: plan.blockers, releaseId: plan.releaseId });
  if (!plan.publishable) throw caseFailureAt('release.plan', plan.blockers.join(',') || 'NOT_PUBLISHABLE');
  const published = await caseRequest(ctx, ctx.release.controller, 'release.publish', {
    releaseId: plan.releaseId, planDigest: plan.planDigest, reviewer: 'lawyer-1', expectedPreviewDigest,
    clientToken: crypto.randomUUID() });
  if (published.current.releaseId !== plan.releaseId) throw caseFailureAt('release.publish', 'RELEASE_ID_MISMATCH');
  const root = path.join(publishRoot, 'versions', plan.releaseId);
  const manifestBytes = await fs.readFile(path.join(root, 'manifest.json'));
  if (caseHash(manifestBytes) !== published.current.manifestSha256) throw caseFailureAt('发布清单', 'DIGEST_MISMATCH');
  const manifest = JSON.parse(manifestBytes);
  if (manifest.releaseId !== plan.releaseId) throw caseFailureAt('发布清单', 'RELEASE_ID_MISMATCH');
  const safeImage = await verifyPublishedScanImage(root, manifest.entries, painted);
  await evidence('发布扫描页回读', { sha256: painted.sha256, bytes: painted.bytes });
  const documents = manifest.entries.filter(entry => /^documents\/[^/\\]+\.md$/u.test(entry.path));
  if (documents.length !== 1) throw caseFailureAt('读取发布文件', 'EXPECTED_ONE_EXPORTED_DOCUMENT');
  const entry = documents[0];
  const file = path.join(root, entry.path);
  const exported = await fs.readFile(file);
  if (exported.length !== entry.byteSize || caseHash(exported) !== entry.digest)
    throw caseFailureAt('读取发布文件', 'EXPORT_DIGEST_MISMATCH');
  const text = new TextDecoder('utf8', { fatal: true }).decode(exported);
  permissions.push(await measurePrivatePath(root, '本地发布版本目录', 0o700),
    await measurePrivatePath(file, '导出文书', 0o600), await measurePrivatePath(safeImage, '导出扫描页', 0o600));
  await evidence('本地输出 POSIX 权限', permissions);
  await verifySyntheticExport(ocrText, listing.rows, text, { path: entry.path, sha256: entry.digest }, evidence);
  if (permissions.some(item => !item.matches)) throw caseFailureAt('POSIX 权限', 'PRIVATE_MODE_OR_OWNER_MISMATCH');
  const unobservedProfiles = [...ctx.profileWitnesses].filter(([, seen]) => !seen).map(([stage]) => stage);
  if (unobservedProfiles.length) return { status: '受阻',
    observation: '导出回读及权限核对完成，未采集到以下阶段的 worker.sb：' + unobservedProfiles.join('、'),
    workspaceId, materialId, findings: listing.rows.length, exportedDocumentSha256: entry.digest };
  return { workspaceId, materialId, findings: listing.rows.length, exportedDocumentSha256: entry.digest };
}

export async function runInstalledCase(options) {
  const { mode, appRoot, scratch, workspaceRoot, evidence } = options;
  const ctx = await openInstalledContext(options);
  try {
    if (mode === 'create') {
      const parent = path.join(await fs.realpath(scratch), '合成案件发布');
      await fs.mkdir(parent, { mode: 0o700 });
      const workspace = await ctx.store.createV2(parent, 'macOS 云端合成扫描验收');
      const reopened = await ctx.store.open(workspace.workspaceId);
      if (reopened.workspaceId !== workspace.workspaceId) throw caseFailureAt('新建案件', 'REOPEN_FAILED');
      await evidence('新建合成案件', { workspaceId: reopened.workspaceId, storageFormat: reopened.storageFormat });
      return { workspaceId: reopened.workspaceId };
    }
    if (mode === 'snapshot') return await inspectCaseSnapshot(ctx);
    if (mode === 'exercise') return await exerciseInstalledCase(ctx, appRoot, workspaceRoot, scratch);
    throw new Error('未知案件验收阶段');
  } finally { await ctx.close(); }
}

// This driver addresses the individual SecretPrompt PID. The input is on stdin,
// so neither ps nor a command trace contains the test passphrase.
export const promptDriver = `
ObjC.import('Foundation');
ObjC.import('ApplicationServices');
ObjC.import('CoreGraphics');
function run(args) {
  if (typeof $.AXIsProcessTrusted !== 'function') throw Error('GUI_API_UNAVAILABLE AXIsProcessTrusted');
  if (!$.AXIsProcessTrusted()) throw Error('AXIsProcessTrusted() = false');
  if (args[1] === 'confirm') {
    if (typeof $.CGPreflightPostEventAccess !== 'function') {
      try { ObjC.bindFunction('CGPreflightPostEventAccess', ['bool', []]); }
      catch { throw Error('GUI_API_UNAVAILABLE CGPreflightPostEventAccess'); }
    }
    if (typeof $.CGPreflightPostEventAccess !== 'function' || typeof $.CGEventCreateKeyboardEvent !== 'function' ||
        typeof $.CGEventPostToPid !== 'function') throw Error('GUI_API_UNAVAILABLE CoreGraphics key events');
    if (!$.CGPreflightPostEventAccess()) throw Error('CGPreflightPostEventAccess() = false');
  }
  const events = Application('System Events');
  const target = events.applicationProcesses.whose({unixId: Number(args[0])})[0];
  for (let i = 0; i < 60; i++) {
    if (target.exists() && target.windows.length > 0) break;
    delay(0.15);
  }
  if (!target.exists() || !target.windows.length) throw Error('SecretPrompt: no AX window');
  const pending = [target.windows[0]];
  let button, field;
  const label = args[1] === 'cancel' ? '取消' : '确定';
  while (pending.length) {
    const element = pending.shift();
    const role = element.role();
    if (role === 'AXButton' && element.name() === label) button = element;
    if (role === 'AXTextField' && element.subrole() === 'AXSecureTextField') field = element;
    pending.push(...element.uiElements());
  }
  if (!field || !button) throw Error('SecretPrompt: secure field or required button missing');
  if (args[1] === 'confirm') {
    const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
    const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
    // The NSSecureTextField may forbid AXValue writes. Send key events only
    // to this helper's PID. Its own NSAlert makes the field first responder.
    const keys = {a:0,b:11,c:8,d:2,e:14,f:3,0:29,1:18,2:19,3:20,4:21,5:23,6:22,7:26,8:28,9:25};
    for (const c of text) {
      for (const down of [true, false]) {
        const key = $.CGEventCreateKeyboardEvent(null, keys[c], down);
        $.CGEventPostToPid(Number(args[0]), key);
      }
    }
    delay(0.25);
  }
  button.click();
  return 'AXPress ' + label;
}`;

function vaultProblem(message, blocked = false) {
  return Object.assign(new Error(message), { blocked });
}

function checkVault(condition, message) {
  if (!condition) throw vaultProblem(message);
}

function safePromptDiagnostic(value, secret) {
  return String(value ?? '').replaceAll(secret.toString('ascii'), '[已隐藏]');
}

function vaultCommand(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 20_000, ...options });
  return { exit: result.status, signal: result.signal, stdout: result.stdout ?? '',
    stderr: result.stderr ?? '', error: result.error?.message };
}

async function drivePrompt(helper, action, secret, evidence) {
  const child = spawn(helper, [], { stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  // The product deliberately sends the length-prefixed secret only on fd 3.
  const frames = [];
  let rawStatus = '', stderr = '', total = 0, startError;
  child.stdout.setEncoding('utf8').on('data', part => { rawStatus += part; });
  child.stderr.setEncoding('utf8').on('data', part => { stderr += part; });
  child.stdio[3].on('data', part => {
    total += part.length;
    if (total > 4100) { part.fill(0); child.kill('SIGKILL'); }
    else frames.push(part);
  });
  child.on('error', err => { startError = err; });
  const closed = new Promise(resolve => child.once('close', (exit, signal) => resolve({ exit, signal })));
  let frame;
  try {
    const timer = setTimeout(() => child.kill('SIGKILL'), 28_000);
    let driver, result;
    try {
      if (child.pid) {
        driver = vaultCommand('/usr/bin/osascript', ['-l', 'JavaScript', '-e', promptDriver,
          String(child.pid), action], { input: action === 'confirm' ? secret : undefined });
        if (driver.exit !== 0) child.kill('SIGKILL');
      }
      result = await closed;
    } finally { clearTimeout(timer); }
    const diagnostic = { ...result, pid: child.pid, stderr: safePromptDiagnostic(stderr, secret),
      spawnError: startError?.message, driver: driver && { ...driver,
        stdout: safePromptDiagnostic(driver.stdout, secret), stderr: safePromptDiagnostic(driver.stderr, secret) } };
    await evidence('SecretPrompt.' + action, diagnostic);
    if (startError) throw startError;
    if (driver.exit !== 0) {
      const reason = diagnostic.driver.stderr || driver.error || 'osascript exit ' + driver.exit;
      const denied = /GUI_API_UNAVAILABLE|(?:AXIsProcessTrusted|CGPreflightPostEventAccess)\(\) = false|assistive access|not allowed|not authorized|accessibility|辅助功能|不允许|-1743|-25211|-10004/iu.test(reason);
      const driverTimeout = /ETIMEDOUT|-1712/u.test([driver.error, reason].join(' '));
      throw vaultProblem(reason, denied || driverTimeout);
    }
    let reply;
    try { reply = JSON.parse(rawStatus); } catch { throw vaultProblem('SECRET_PROMPT_INVALID_STATUS'); }
    frame = Buffer.concat(frames);
    if (action === 'cancel') {
      checkVault(result.exit === 3 && reply.ok === false && reply.code === 'CANCELLED' && frame.length === 0,
        'SECRET_PROMPT_CANCEL_PROTOCOL');
    } else {
      checkVault(result.exit === 0 && reply.ok === true && reply.bytes === secret.length &&
        frame.length === 4 + secret.length && frame.readUInt32BE(0) === secret.length &&
        crypto.timingSafeEqual(frame.subarray(4), secret), 'SECRET_PROMPT_CONFIRM_PROTOCOL');
    }
    await evidence('SecretPrompt.' + action + '.protocol', { ok: reply.ok, exit: result.exit,
      ...(action === 'cancel' ? { code: 'CANCELLED', fd3Empty: true } : { fd3MatchesInput: true }) });
  } finally {
    frame?.fill(0);
    for (const part of frames) part.fill(0);
  }
}

async function verifyPromptGui({ appRoot, evidence }, secret) {
  const helper = path.join(appRoot, 'out/native/macos/SecretPrompt');
  const binary = await fs.lstat(helper);
  checkVault(binary.isFile() && (binary.mode & 0o111) !== 0, 'SECRET_PROMPT_NOT_EXECUTABLE');
  const format = vaultCommand('/usr/bin/file', ['-b', helper]);
  const arm64 = vaultCommand('/usr/bin/lipo', [helper, '-verify_arch', 'arm64']);
  await evidence('SecretPrompt.Mach-O', { format, arm64 });
  checkVault(format.exit === 0 && /Mach-O.*executable/u.test(format.stdout) && arm64.exit === 0,
    'SECRET_PROMPT_INVALID_ARM64_EXECUTABLE');
  const gui = vaultCommand('/bin/launchctl', ['print', 'gui/' + process.getuid()],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  await evidence('SecretPrompt.GUI会话', gui);
  if (gui.exit !== 0) throw vaultProblem(gui.stderr || gui.error || 'launchctl GUI domain unavailable', true);
  await drivePrompt(helper, 'cancel', secret, evidence);
  await drivePrompt(helper, 'confirm', secret, evidence);
  return '已点击取消和确定。取消未发送秘密字节，确认返回的 fd 3 帧与输入一致。';
}

async function importVaultText(ctx, directory) {
  const text = '独立合成口令测试。联系电话：13800138000，电子邮箱：ops@example.com。\n';
  const file = path.join(directory, '独立口令合成材料.txt');
  await fs.writeFile(file, text, { mode: 0o600, flag: 'wx' });
  const imported = await ctx.api.importSelected(ctx.store, ctx.workspaceId, [file]);
  const [material] = imported.documents;
  await ctx.evidence('独立合成文本案导入', { workspaceId: ctx.workspaceId, accepted: imported.lastBatch?.accepted,
    rejected: imported.lastBatch?.rejected.map(entry => entry.code), materialId: material?.materialId });
  checkVault(imported.documents.length === 1 && imported.lastBatch?.accepted === 1 && material.sha256 === caseHash(text),
    'VAULT_FIXTURE_IMPORT_FAILED');
  const current = await askCase(ctx, 'policy.get');
  const policy = await askCase(ctx, 'policy.set', { expectedPolicyDigest: current.policyDigest,
    clientToken: crypto.randomUUID(), policy: { policyVersion: ctx.api.sensitiveCategoryCatalog.policyVersion,
      enabled: ['phone', 'email'] } });
  await observeWorker(ctx, 'SidecarHost', ctx.roots.recoveryRoot, 'scan.run',
    () => askCase(ctx, 'scan.run', { materialIds: [material.materialId], policyDigest: policy.policyDigest,
      timeoutMs: 120000, clientToken: crypto.randomUUID() }));
  const scanned = await askCase(ctx, 'scan.receipt');
  checkVault(scanned.receipt && !scanned.stale, 'VAULT_FIXTURE_SCAN_RECEIPT_MISSING');
  await askCase(ctx, 'resolve.run', { scanReceiptDigest: caseHash(ctx.api.canonicalJson(scanned.receipt)),
    clientToken: crypto.randomUUID() });
  const resolution = await askCase(ctx, 'resolve.receipt');
  await ctx.evidence('独立合成文本案分组', { workspaceId: ctx.workspaceId, entityCount: resolution.entities.length });
  checkVault(resolution.entities.length > 0, 'VAULT_FIXTURE_HAS_NO_ENTITIES');
}

async function verifyVaultInMemory(options, secret) {
  const { evidence } = options;
  let workspaceId = options.workspaceId;
  let cancel = true, calls = 0, ctx, stage = 'WorkspaceStore.open';
  const collectSecret = async () => { calls++; return cancel ? null : Buffer.from(secret); };
  const open = () => openInstalledContext({ ...options, workspaceId, collectSecret });
  let caseLabel = '合成扫描案件';
  try {
    ctx = await open();
    stage = 'vault.status.初始';
    let initial = workspaceId ? await askCase(ctx, 'vault.status') : null;
    await evidence(stage, { workspaceId, initial });
    // The GUI and cryptographic flows can be measured even if OCR failed.
    // A separate registered TXT case leaves the original reinstall witness intact.
    if (!workspaceId || (initial.state === 'missing' && !initial.resolutionDigest)) {
      stage = '独立合成文本案准备';
      caseLabel = '独立合成文本案';
      const directory = await fs.mkdtemp(path.join(await fs.realpath(options.scratch), 'vault-fixture-'));
      const parent = path.join(directory, '发布');
      await fs.mkdir(parent, { mode: 0o700 });
      const created = await ctx.store.createV2(parent, 'macOS 独立口令验收');
      workspaceId = created.workspaceId;
      await evidence(stage, { originalWorkspaceId: options.workspaceId ?? null, workspaceId,
        reason: !initial ? '扫描案件未建立' : '扫描案件没有可封印的复核实体' });
      const previous = ctx;
      ctx = undefined;
      await previous.close();
      ctx = await open();
      await importVaultText(ctx, directory);
      initial = await askCase(ctx, 'vault.status');
      await evidence('独立合成文本案 vault.status', initial);
    }
    checkVault(initial.state === 'missing' && /^[0-9a-f]{64}$/u.test(initial.resolutionDigest),
      'VAULT_INITIAL_STATE_UNEXPECTED');
    const fields = { resolutionDigest: initial.resolutionDigest, createOnly: true };
    let refusal;
    stage = 'vault.seal.内存取消';
    try { await askCase(ctx, 'vault.seal', { ...fields, clientToken: crypto.randomUUID() }); }
    catch (err) { refusal = err.code ?? err.message; }
    const afterCancel = await askCase(ctx, 'vault.status');
    await evidence(stage, { refusal: refusal && safePromptDiagnostic(refusal, secret), collectorCalls: calls, afterCancel });
    checkVault(refusal === 'SENSITIVE_VAULT_KEY_UNAVAILABLE' && calls === 1 &&
      afterCancel.state === 'missing' && afterCancel.resolutionDigest === initial.resolutionDigest,
    'VAULT_CANCEL_NOT_CONFIRMED');

    cancel = false;
    calls = 0;
    stage = 'vault.seal.内存确认';
    const receipt = await askCase(ctx, 'vault.seal', { ...fields, clientToken: crypto.randomUUID() });
    const sealed = await askCase(ctx, 'vault.status');
    await evidence('vault.seal.内存确认', { collectorCalls: calls, state: sealed.state,
      caseId: receipt.caseId, recordCount: receipt.recordCount, envelopeSha256: receipt.envelopeSha256 });
    checkVault(sealed.state === 'ready' && calls === 2 && receipt.caseId === workspaceId &&
      receipt.recordCount > 0, 'VAULT_CONFIRM_NOT_CONFIRMED');

    stage = '关闭后重新打开原案';
    const prior = ctx;
    ctx = undefined;
    await prior.close();
    calls = 0;
    ctx = await open();
    const reopened = await askCase(ctx, 'vault.status');
    checkVault(ctx.workspace.workspaceId === workspaceId && reopened.state === 'ready', 'VAULT_REOPEN_FAILED');
    stage = 'audit.verify.同口令重开';
    const verified = await ctx.api.runReleaseAuditVerify({ ...ctx.roots, store: ctx.store,
      caseController: ctx.channel.controller, collectSecret },
    { protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId, action: 'audit.verify' },
    AbortSignal.timeout(120_000));
    await evidence('audit.verify.同口令重开', { workspaceId, state: reopened.state, collectorCalls: calls,
      ok: verified.ok, claims: verified.claims, issues: verified.issues });
    checkVault(calls === 1 && verified.ok && verified.claims.tokens === true && verified.claims.envelope === true &&
      verified.claims.binding === true && verified.issues.length === 0, 'VAULT_VERIFY_FAILED');
    return caseLabel + '取消返回缺钥错误。双次确认完成封印，重开同一案件后，同口令通过令牌、密文与案件绑定校验。';
  } catch (err) {
    if (stage === '独立合成文本案准备') err.blocked = true;
    err.stage = [stage, err.stage].filter(Boolean).join(' / ');
    await evidence(stage + '.错误', { code: err.code, message: safePromptDiagnostic(err.message, secret) });
    throw err;
  } finally {
    if (ctx) await ctx.close();
  }
}

async function runInstalledVault(options) {
  const outcomes = [];
  for (const [name, probe] of [['图形弹窗', verifyPromptGui], ['内存采集器', verifyVaultInMemory]]) {
    const secret = Buffer.from(crypto.randomBytes(24).toString('hex'), 'ascii');
    let result;
    try {
      result = { name, status: '通过', observation: await probe(options, secret) };
    } catch (err) {
      result = { name, status: err.blocked ? '受阻' : '失败', code: err.code, stage: err.stage,
        observation: [err.stage, err.code, safePromptDiagnostic(err.message, secret)].filter(Boolean).join(' / ') };
    } finally { secret.fill(0); }
    outcomes.push(result);
    await options.evidence(name, result);
  }
  return { status: ['失败', '受阻', '通过'].find(status => outcomes.some(item => item.status === status)),
    observation: outcomes.map(item => item.name + ' ' + item.status + '（' + item.observation + '）').join('。') };
}
