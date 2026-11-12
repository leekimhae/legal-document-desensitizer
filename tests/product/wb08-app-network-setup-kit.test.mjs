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

const builderUrl = new URL('../../tools/wb08/build-app-network-setup-kit.mjs', import.meta.url);
const builderPath = fileURLToPath(builderUrl);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const planPath = join(repoRoot, 'artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
const corePath = join(repoRoot, 'tools/wb08/set-target-app-network.ps1');
const archiveRoot = 'WB08-App-Network-Setup';
const archiveName = 'WB08-应用专属禁网设置-20261112.zip';
const members = ['01-设置禁网.cmd', '02-恢复本包规则.cmd', 'set-target-app-network.ps1', 'seven-programs.json', '使用说明.txt', 'kit-manifest.json'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function fixture(t, action) {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-network-kit-'));
  let completed = false;
  t.after(() => {
    if (!completed) {
      t.diagnostic('Failed fixture and package retained: ' + folder);
      return;
    }
    assert.equal(dirname(resolve(folder)), resolve(tmpdir()));
    assert.ok(resolve(folder).startsWith(resolve(tmpdir()) + sep + 'wb08-network-kit-'));
    rmSync(folder, { recursive: true });
  });
  await action(folder, await import(builderUrl));
  completed = true;
}

function extractKit(zip, kit) {
  mkdirSync(kit, { recursive: true });
  for (const entry of readCentralDirectory(zip)) {
    assert.ok(entry.name.startsWith(archiveRoot + '/'));
    const name = entry.name.slice(archiveRoot.length + 1);
    assert.ok(members.includes(name));
    writeFileSync(join(kit, name), readEntry(zip, entry.name).data);
  }
}

// This inert executable records argv and returns a requested code. It cannot
// interpret PowerShell or execute the packaged core, firewall cmdlets or Apply.
function fakePowerShell(folder) {
  const fakeRoot = join(folder, 'fake-system');
  const binary = join(fakeRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  mkdirSync(dirname(binary), { recursive: true });
  const source = join(folder, 'FakePowerShell.cs');
  writeFileSync(source, `using System;
using System.IO;
using System.Text;
class FakePowerShell {
  static int Main(string[] args) {
    File.WriteAllLines(Environment.GetEnvironmentVariable("WB08_MOCK_LOG"), args, new UTF8Encoding(false));
    Console.WriteLine("WB08_INERT_POWERSHELL_ARGV_STUB");
    return Int32.Parse(Environment.GetEnvironmentVariable("WB08_MOCK_EXIT"));
  }
}
`, 'utf8');
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  assert.ok(existsSync(compiler), 'Existing Windows compiler required; no installation is attempted');
  const compiled = spawnSync(compiler, ['/nologo', '/target:exe', '/out:' + binary, source], {
    encoding: 'utf8', timeout: 30_000, windowsHide: true,
  });
  assert.ifError(compiled.error);
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
  assert.ok(existsSync(binary));
  assert.notEqual(resolve(fakeRoot).toLowerCase(), resolve(process.env.SystemRoot).toLowerCase());
  return fakeRoot;
}

test('WB08 application network setup kit has a dedicated builder with an immutable seven-program plan', async () => {
  assert.ok(existsSync(builderPath), 'Missing dedicated application network setup kit builder');
  const api = await import(builderUrl);
  assert.equal(api.TRUSTED_PLAN.sha256, '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6');
  assert.equal(typeof api.buildAppNetworkSetupKit, 'function');
  assert.equal(typeof api.validateTrustedSevenPrograms, 'function');
});

test('fixed seven-program plan matches the trusted R2 manifest and rejects altered configuration bytes', async () => {
  const api = await import(builderUrl);
  const raw = readFileSync(planPath);
  const plan = api.validateTrustedSevenPrograms(raw);
  assert.equal(raw.length, 1625);
  assert.equal(sha(raw), api.TRUSTED_PLAN.sha256);
  assert.equal(plan.targetMachine, 'DESKTOP-86A9ATK');
  assert.equal(plan.softwareRoot, 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版');
  assert.equal(plan.programs.length, 7);
  assert.equal(plan.programs.reduce((sum, row) => sum + row.bytes, 0), 245706736);
  const r2 = JSON.parse(loadTrustedR2Manifest().raw.toString('utf8'));
  for (const program of plan.programs) {
    const row = r2.entries.find(entry => entry.path === program.relativePath);
    assert.ok(row, program.relativePath);
    assert.equal(program.bytes, row.bytes, program.relativePath);
    assert.equal(program.sha256, row.sha256, program.relativePath);
  }
  const changed = structuredClone(plan);
  changed.programs[0].relativePath = 'UU/UU.exe';
  assert.throws(() => api.validateTrustedSevenPrograms(Buffer.from(JSON.stringify(changed))), /TRUSTED_PLAN/u);
  assert.throws(() => api.validateTrustedSevenPrograms(Buffer.concat([raw, Buffer.from('\n')])), /TRUSTED_PLAN/u);
  assert.equal(sha(readFileSync(planPath)), api.TRUSTED_PLAN.sha256, 'test never edits the trusted plan');
});

test('production ZIP has only approved members and copies core and fixed plan byte for byte', async t => {
  await fixture(t, async (folder, api) => {
    const build = await api.buildAppNetworkSetupKit({ outputDirectory: join(folder, 'build') });
    const zip = build.zipPath;
    assert.deepEqual(readCentralDirectory(zip).map(row => row.name).sort(), members.map(name => archiveRoot + '/' + name).sort());
    const kitManifest = JSON.parse(readEntry(zip, archiveRoot + '/kit-manifest.json').data.toString('utf8'));
    assert.equal(kitManifest.members.length, members.length - 1);
    for (const name of members) {
      const row = readEntry(zip, archiveRoot + '/' + name);
      assert.equal(row.crcAgrees, true, name);
      assert.equal(row.sizeAgrees, true, name);
      const pin = name === 'kit-manifest.json' ? null : kitManifest.members.find(item => item.path === name);
      if (pin) {
        assert.equal(pin.bytes, row.bytes, name);
        assert.equal(pin.sha256, row.sha256, name);
      }
      if (name.endsWith('.cmd')) {
        assert.ok([...row.data].every(byte => byte < 128), 'CMD content must be ASCII without BOM');
        const text = row.data.toString('ascii');
        assert.match(text, /setlocal DisableDelayedExpansion/iu);
        assert.match(text, /%SystemRoot%\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe/u);
        assert.match(text, /-NoProfile -ExecutionPolicy Bypass -File/u);
        assert.ok(text.indexOf('set "setupExit=%errorlevel%"') < text.indexOf('pause'));
        assert.match(text, /exit \/b %setupExit%/u);
        assert.doesNotMatch(text, /RunAs|Start-Process|netsh|Set-NetFirewall|Remove-NetFirewall/iu);
      }
    }
    const core = readEntry(zip, archiveRoot + '/set-target-app-network.ps1').data;
    assert.deepEqual([...core.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.deepEqual(core, readFileSync(corePath));
    assert.ok(core.toString('utf8').includes(api.TRUSTED_PLAN.sha256));
    const plan = readEntry(zip, archiveRoot + '/seven-programs.json').data;
    assert.deepEqual(plan, readFileSync(planPath));
    const instructions = readEntry(zip, archiveRoot + '/使用说明.txt').data.toString('utf8');
    assert.match(instructions, /保持 UU/u);
    assert.match(instructions, /管理员.*01/u);
    assert.match(instructions, /APPLIED_RULES_READBACK/u);
    assert.match(instructions, /02.*不要现在运行/u);
    assert.match(instructions, /state.*整个目录/u);
    assert.match(instructions, /不修改.*Profiles/u);
    assert.match(instructions, /不启动.*软件/u);
    assert.match(instructions, /七个 exe|7 个 exe/u);
    assert.match(instructions, /245/u);
    assert.match(instructions, /普通 T.*start-portable\.cmd.*无参数/u);
    assert.match(instructions, /未打开案件/u);
    assert.match(instructions, /新建本地数据.*恢复辅助进程.*不是只读/u);
    assert.match(instructions, /state.*results.*一个 ZIP.*首页截图.*一次回交/u);
    assert.match(instructions, /异常.*不重试|不重复启动/u);
    assert.doesNotMatch(instructions, /需要读取约 3\.85GB/u);
    assert.equal(build.bytes, readFileSync(zip).length);
    assert.equal(build.sha256, sha(readFileSync(zip)));
    assert.equal(build.core.sha256, sha(core));
    assert.equal(build.plan.sha256, api.TRUSTED_PLAN.sha256);
    assert.equal(build.firewallModified, false);
    assert.equal(build.productExecuted, false);
    assert.equal(readFileSync(zip + '.sha256.txt', 'utf8'), `${build.sha256}  ${archiveName}\r\n`);
  });
});

test('CLI works through the active checkout alias and repeated builds reproduce the ZIP', async t => {
  await fixture(t, async (folder, api) => {
    const invocation = join(process.cwd(), 'tools/wb08/build-app-network-setup-kit.mjs');
    const outputDirectory = join(folder, 'cli');
    const run = spawnSync(process.execPath, [existsSync(invocation) ? invocation : builderPath, '--output', outputDirectory], {
      encoding: 'utf8', timeout: 30_000, windowsHide: true,
    });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.ok(existsSync(join(outputDirectory, archiveName)), 'CLI must produce an actual ZIP');
    const cli = JSON.parse(run.stdout);
    const repeated = await api.buildAppNetworkSetupKit({ outputDirectory: join(folder, 'repeated') });
    assert.equal(cli.sha256, repeated.sha256);
    assert.equal(cli.plan.sha256, api.TRUSTED_PLAN.sha256);
  });
});

test('builder refuses source/configuration override options before writing output', async t => {
  await fixture(t, async (folder, api) => {
    const outputDirectory = join(folder, 'rejected');
    await assert.rejects(api.buildAppNetworkSetupKit({ outputDirectory, planPath: join(folder, 'forged.json') }), /BUILD_OPTION/u);
    await assert.rejects(api.buildAppNetworkSetupKit({ outputDirectory, coreScriptPath: join(folder, 'forged.ps1') }), /BUILD_OPTION/u);
    assert.equal(existsSync(outputDirectory), false);
  });
});

test('compiled PowerShell stand-in remains inert with an isolated SystemRoot', { skip: process.platform !== 'win32' }, async t => {
  await fixture(t, async folder => {
    const fakeRoot = fakePowerShell(folder);
    const log = join(folder, 'stub-only-arguments.txt');
    const args = ['-NoProfile', '-File', join(folder, 'nonexistent.ps1'), '-Action', 'Apply'];
    const run = spawnSync(join(fakeRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), args, {
      encoding: 'utf8', timeout: 30_000, windowsHide: true,
      env: { ...process.env, SystemRoot: fakeRoot, WB08_MOCK_LOG: log, WB08_MOCK_EXIT: '2' },
    });
    assert.ifError(run.error);
    assert.equal(run.status, 2, run.stdout + run.stderr);
    assert.match(run.stdout, /WB08_INERT_POWERSHELL_ARGV_STUB/u);
    assert.deepEqual(readFileSync(log, 'utf8').trimEnd().split(/\r?\n/u), args);
  });
});

for (const [name, action] of [['01-设置禁网.cmd', 'Apply'], ['02-恢复本包规则.cmd', 'Restore']]) {
  test(`${name} invokes only the inert PowerShell mock and preserves exit 0, 1 and 2 in special-character paths`, { skip: process.platform !== 'win32' }, async t => {
    await fixture(t, async (folder, api) => {
      const build = await api.buildAppNetworkSetupKit({ outputDirectory: join(folder, 'build') });
      const kit = join(folder, '应用专属 & 100% ! 工具');
      extractKit(build.zipPath, kit);
      const fakeRoot = fakePowerShell(folder);
      const log = join(folder, 'mock-arguments.txt');
      for (const exitCode of [0, 1, 2]) {
        const run = spawnSync(join(process.env.SystemRoot, 'System32/cmd.exe'), ['/d', '/s', '/c', '""%WB08_FIXTURE_COMMAND%""'], {
          encoding: 'utf8', timeout: 30_000, windowsHide: true, windowsVerbatimArguments: true, input: '\r\n',
          env: { ...process.env, SystemRoot: fakeRoot, WB08_FIXTURE_COMMAND: join(kit, name), WB08_MOCK_LOG: log, WB08_MOCK_EXIT: String(exitCode) },
        });
        assert.ifError(run.error);
        assert.equal(run.status, exitCode, run.stdout + run.stderr);
        assert.match(run.stdout, /WB08_INERT_POWERSHELL_ARGV_STUB/u);
        const args = readFileSync(log, 'utf8').trimEnd().split(/\r?\n/u);
        assert.equal(realpathSync(args[4]).toLowerCase(), realpathSync(join(kit, 'set-target-app-network.ps1')).toLowerCase());
        args[4] = '<verified-kit-script>';
        assert.deepEqual(args, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '<verified-kit-script>', '-Action', action]);
        assert.equal(existsSync(join(kit, 'state')), false, 'real core must never execute');
        assert.equal(existsSync(join(kit, 'results')), false, 'real core must never execute');
      }
    });
  });
}
