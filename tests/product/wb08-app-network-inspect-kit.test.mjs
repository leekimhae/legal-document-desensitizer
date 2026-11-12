import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';
import { loadTrustedR2Manifest } from '../../tools/wb08/build-readonly-r2-audit-kit.mjs';

const builderUrl = new URL('../../tools/wb08/build-app-network-inspect-kit.mjs', import.meta.url);
const builderPath = fileURLToPath(builderUrl);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const planPath = join(repoRoot, 'artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
const corePath = join(repoRoot, 'tools/wb08/set-target-app-network.ps1');
const archiveRoot = 'WB08-App-Network-Inspect';
const archiveName = 'WB08-现有禁网规则只读快照-20261112.zip';
const names = ['01-只读快照.cmd', 'set-target-app-network.ps1', 'seven-programs.json', '使用说明.txt', 'kit-manifest.json'];
const sha = raw => createHash('sha256').update(raw).digest('hex');

async function fixture(t, action) {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-network-inspect-kit-'));
  let completed = false;
  t.after(() => {
    if (!completed) { t.diagnostic('Failed fixture/package retained: ' + folder); return; }
    assert.equal(dirname(resolve(folder)), resolve(tmpdir()));
    assert.ok(resolve(folder).startsWith(resolve(tmpdir()) + sep + 'wb08-network-inspect-kit-'));
    rmSync(folder, { recursive: true });
  });
  await action(folder, await import(builderUrl));
  completed = true;
}

function extractKit(archive, kit) {
  mkdirSync(kit, { recursive: true });
  for (const entry of readCentralDirectory(archive)) {
    assert.ok(entry.name.startsWith(archiveRoot + '/'));
    const name = entry.name.slice(archiveRoot.length + 1);
    assert.ok(names.includes(name));
    writeFileSync(join(kit, name), readEntry(archive, entry.name).data);
  }
}

function oldEvidenceSnapshot() {
  return [
    'tools/wb08/build-app-network-setup-kit.mjs',
    'artifacts/WB-08/app-network-setup-20261112/package/WB08-应用专属禁网设置-20261112.zip',
    'artifacts/WB-08/app-network-setup-20261112/package/build-summary.json',
    'artifacts/WB-08/app-network-continue-20261112/returned-01/original-report.json',
    'artifacts/WB-08/app-network-continue-20261112/returned-01/original-state.json',
    'artifacts/WB-08/app-network-continue-20261112/returned-01/original-journal.jsonl',
  ].map(path => [path, existsSync(join(repoRoot, path)) ? sha(readFileSync(join(repoRoot, path))) : null]);
}

// This executable has no PowerShell interpreter. It only records argv and exits;
// no packaged core, firewall command, product or target executable can run.
function fakePowerShell(folder) {
  const fakeRoot = join(folder, 'fake-system');
  const binary = join(fakeRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  mkdirSync(dirname(binary), { recursive: true });
  const source = join(folder, 'InertPowerShell.cs');
  writeFileSync(source, `using System;
using System.IO;
using System.Text;
class InertPowerShell {
  static int Main(string[] args) {
    File.WriteAllLines(Environment.GetEnvironmentVariable("WB08_MOCK_LOG"), args, new UTF8Encoding(false));
    Console.WriteLine("WB08_INERT_INSPECT_POWERSHELL_STUB");
    return Int32.Parse(Environment.GetEnvironmentVariable("WB08_MOCK_EXIT"));
  }
}
`, 'utf8');
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  assert.ok(existsSync(compiler), 'Existing compiler required; no installation attempted');
  const run = spawnSync(compiler, ['/nologo', '/target:exe', '/out:' + binary, source], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.notEqual(resolve(fakeRoot).toLowerCase(), resolve(process.env.SystemRoot).toLowerCase());
  return fakeRoot;
}

test('WB08 rule inspection has a dedicated builder and fixed seven-program trust anchor', async () => {
  assert.ok(existsSync(builderPath), 'Missing dedicated read-only rule inspection builder');
  const api = await import(builderUrl);
  assert.equal(api.TRUSTED_PLAN.sha256, '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6');
  assert.equal(typeof api.buildAppNetworkInspectKit, 'function');
  assert.equal(typeof api.validateTrustedSevenPrograms, 'function');
});

test('inspection plan keeps the original seven pins and rejects configuration drift', async () => {
  const api = await import(builderUrl);
  const raw = readFileSync(planPath);
  const plan = api.validateTrustedSevenPrograms(raw);
  assert.equal(raw.length, 1625);
  assert.equal(sha(raw), api.TRUSTED_PLAN.sha256);
  assert.equal(plan.targetMachine, 'DESKTOP-86A9ATK');
  assert.equal(plan.programs.length, 7);
  const r2 = JSON.parse(loadTrustedR2Manifest().raw.toString('utf8'));
  for (const program of plan.programs) {
    const original = r2.entries.find(row => row.path === program.relativePath);
    assert.equal(original?.bytes, program.bytes, program.relativePath);
    assert.equal(original?.sha256, program.sha256, program.relativePath);
  }
  const changed = structuredClone(plan);
  changed.programs[0].relativePath = 'UU/UU.exe';
  assert.throws(() => api.validateTrustedSevenPrograms(Buffer.from(JSON.stringify(changed))), /TRUSTED_PLAN/u);
  assert.throws(() => api.validateTrustedSevenPrograms(Buffer.concat([raw, Buffer.from('\n')])), /TRUSTED_PLAN/u);
});

test('inspection ZIP has only five approved members and preserves original source and receipts', async t => {
  await fixture(t, async (folder, api) => {
    const previous = oldEvidenceSnapshot();
    const build = await api.buildAppNetworkInspectKit({ outputDirectory: join(folder, 'build') });
    assert.deepEqual(oldEvidenceSnapshot(), previous);
    const archive = build.zipPath;
    assert.deepEqual(readCentralDirectory(archive).map(row => row.name).sort(), names.map(name => archiveRoot + '/' + name).sort());
    const manifest = JSON.parse(readEntry(archive, archiveRoot + '/kit-manifest.json').data.toString('utf8'));
    assert.equal(manifest.action, 'Inspect');
    assert.equal(manifest.modifiesFirewall, false);
    assert.equal(manifest.writesOriginalTool, false);
    assert.equal(manifest.hashesProductExecutables, false);
    assert.equal(manifest.authenticatesHistoricalBaseline, false);
    assert.equal(manifest.members.length, names.length - 1);
    for (const name of names) {
      const row = readEntry(archive, archiveRoot + '/' + name);
      assert.equal(row.crcAgrees, true, name);
      assert.equal(row.sizeAgrees, true, name);
      if (name !== 'kit-manifest.json') {
        const pin = manifest.members.find(member => member.path === name);
        assert.equal(pin?.bytes, row.bytes, name);
        assert.equal(pin?.sha256, row.sha256, name);
      }
    }
    const command = readEntry(archive, archiveRoot + '/01-只读快照.cmd').data;
    assert.ok([...command].every(byte => byte < 128), 'CMD must be ASCII without BOM');
    const text = command.toString('ascii');
    assert.match(text, /setlocal DisableDelayedExpansion/iu);
    assert.match(text, /%SystemRoot%\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe/u);
    assert.match(text, /-NoProfile -ExecutionPolicy Bypass -File/u);
    assert.match(text, /-Action Inspect/u);
    assert.ok(text.indexOf('set "inspectExit=%errorlevel%"') < text.indexOf('pause'));
    assert.match(text, /exit \/b %inspectExit%/u);
    assert.doesNotMatch(text, /-Action (Apply|Restore|Continue)|Start-Process|RunAs|netsh/iu);
    const core = readEntry(archive, archiveRoot + '/set-target-app-network.ps1').data;
    assert.deepEqual([...core.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.deepEqual(core, readFileSync(corePath));
    assert.ok(/ValidateSet\([^)]*['"]Inspect['"]/u.test(core.toString('utf8')), 'CORE_INSPECT_ENTRY_REQUIRED');
    assert.ok(/\$Action\s*=\s*['"]Inspect['"]/u.test(core.toString('utf8').slice(0, 512)), 'CORE_INSPECT_SAFE_DEFAULT_REQUIRED');
    assert.ok(core.toString('utf8').includes(api.TRUSTED_PLAN.sha256));
    assert.deepEqual(readEntry(archive, archiveRoot + '/seven-programs.json').data, readFileSync(planPath));
    const instructions = readEntry(archive, archiveRoot + '/使用说明.txt').data.toString('utf8');
    assert.match(instructions, /原报告.*01.*当前实际情况/u);
    assert.match(instructions, /旧工具.*原位置.*不动/u);
    assert.match(instructions, /另外.*全新目录/u);
    assert.match(instructions, /软件.*关闭.*UU.*在线/u);
    assert.match(instructions, /管理员.*01.*一次/u);
    assert.match(instructions, /INSPECTED_RULES_ONLY.*退出码 0.*不启动/u);
    assert.match(instructions, /整个.*Inspect.*文件夹.*ZIP.*一次回交/u);
    assert.match(instructions, /异常.*完整.*截图/u);
    assert.match(instructions, /不.*七个 exe.*哈希|不.*七个 exe.*SHA256/u);
    assert.doesNotMatch(instructions, /双击.*start-portable|启动.*未打开案件/u);
    assert.equal(build.sha256, sha(readFileSync(archive)));
    assert.equal(build.bytes, readFileSync(archive).length);
    assert.equal(build.core.sha256, sha(core));
    assert.equal(build.plan.sha256, api.TRUSTED_PLAN.sha256);
    assert.equal(build.firewallModified, false);
    assert.equal(build.productExecuted, false);
    assert.equal(build.inspectionCompleted, false);
    assert.equal(readFileSync(archive + '.sha256.txt', 'utf8'), `${build.sha256}  ${archiveName}\r\n`);
  });
});

test('inspection CLI works through the active checkout alias and builds reproducible ZIPs', async t => {
  await fixture(t, async (folder, api) => {
    const invocation = join(process.cwd(), 'tools/wb08/build-app-network-inspect-kit.mjs');
    const outputDirectory = join(folder, 'cli');
    const run = spawnSync(process.execPath, [existsSync(invocation) ? invocation : builderPath, '--output', outputDirectory], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.ok(existsSync(join(outputDirectory, archiveName)));
    const cli = JSON.parse(run.stdout);
    const repeated = await api.buildAppNetworkInspectKit({ outputDirectory: join(folder, 'repeated') });
    assert.equal(cli.sha256, repeated.sha256);
  });
});

test('inspection builder refuses source, plan and original-tool overrides before output', async t => {
  await fixture(t, async (folder, api) => {
    const outputDirectory = join(folder, 'rejected');
    for (const key of ['coreScriptPath', 'planPath', 'oldToolRoot']) {
      await assert.rejects(api.buildAppNetworkInspectKit({ outputDirectory, [key]: folder }), /BUILD_OPTION/u);
    }
    assert.equal(existsSync(outputDirectory), false);
  });
});

test('inspection builder CLI refuses Apply, Restore and Continue action selection', async () => {
  for (const action of ['Apply', 'Restore', 'Continue']) {
    const run = spawnSync(process.execPath, [builderPath, '--action', action], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
    assert.ifError(run.error);
    assert.notEqual(run.status, 0, action);
    assert.match(run.stderr, /Usage:/u);
  }
});

test('inspection PowerShell stand-in cannot interpret the nonexistent core', { skip: process.platform !== 'win32' }, async t => {
  await fixture(t, async folder => {
    const fakeRoot = fakePowerShell(folder);
    const log = join(folder, 'args.txt');
    const args = ['-File', join(folder, 'nonexistent.ps1'), '-Action', 'Inspect'];
    const run = spawnSync(join(fakeRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), args, { encoding: 'utf8', timeout: 30_000, windowsHide: true, env: { ...process.env, SystemRoot: fakeRoot, WB08_MOCK_LOG: log, WB08_MOCK_EXIT: '2' } });
    assert.ifError(run.error);
    assert.equal(run.status, 2, run.stdout + run.stderr);
    assert.match(run.stdout, /WB08_INERT_INSPECT_POWERSHELL_STUB/u);
    assert.deepEqual(readFileSync(log, 'utf8').trimEnd().split(/\r?\n/u), args);
  });
});

test('read-only CMD only invokes the inert mock and preserves exit 0, 1 and 2 in special-character paths', { skip: process.platform !== 'win32' }, async t => {
  await fixture(t, async (folder, api) => {
    const build = await api.buildAppNetworkInspectKit({ outputDirectory: join(folder, 'build') });
    const kit = join(folder, '只读规则 & 100% ! 工具');
    extractKit(build.zipPath, kit);
    const fakeRoot = fakePowerShell(folder);
    const log = join(folder, 'args.txt');
    for (const exitCode of [0, 1, 2]) {
      const run = spawnSync(join(process.env.SystemRoot, 'System32/cmd.exe'), ['/d', '/s', '/c', '""%WB08_FIXTURE_COMMAND%""'], {
        encoding: 'utf8', timeout: 30_000, windowsHide: true, windowsVerbatimArguments: true, input: '\r\n',
        env: { ...process.env, SystemRoot: fakeRoot, WB08_FIXTURE_COMMAND: join(kit, '01-只读快照.cmd'), WB08_MOCK_LOG: log, WB08_MOCK_EXIT: String(exitCode) },
      });
      assert.ifError(run.error);
      assert.equal(run.status, exitCode, run.stdout + run.stderr);
      assert.match(run.stdout, /WB08_INERT_INSPECT_POWERSHELL_STUB/u);
      const args = readFileSync(log, 'utf8').trimEnd().split(/\r?\n/u);
      assert.equal(realpathSync(args[4]).toLowerCase(), realpathSync(join(kit, 'set-target-app-network.ps1')).toLowerCase());
      args[4] = '<verified-kit-script>';
      assert.deepEqual(args, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '<verified-kit-script>', '-Action', 'Inspect']);
      assert.equal(existsSync(join(kit, 'state')), false);
      assert.equal(existsSync(join(kit, 'results')), false);
    }
  });
});
