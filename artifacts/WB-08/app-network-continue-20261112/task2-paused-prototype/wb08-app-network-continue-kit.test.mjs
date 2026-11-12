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

const builderUrl = new URL('../../tools/wb08/build-app-network-continue-kit.mjs', import.meta.url);
const builderPath = fileURLToPath(builderUrl);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const corePath = join(repoRoot, 'tools/wb08/set-target-app-network.ps1');
const planPath = join(repoRoot, 'artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
const archiveRoot = 'WB08-App-Network-Continue';
const archiveName = 'WB08-应用禁网接续修复-20261112.zip';
const names = ['01-接续禁网.cmd', '02-恢复本次规则.cmd', 'set-target-app-network.ps1', 'seven-programs.json', '使用说明.txt', 'kit-manifest.json'];
const sha = raw => createHash('sha256').update(raw).digest('hex');

async function fixture(t, action) {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-network-continue-kit-'));
  let completed = false;
  t.after(() => {
    if (!completed) { t.diagnostic('Failed fixture/package retained: ' + folder); return; }
    assert.equal(dirname(resolve(folder)), resolve(tmpdir()));
    assert.ok(resolve(folder).startsWith(resolve(tmpdir()) + sep + 'wb08-network-continue-kit-'));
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

// A managed executable that only records argv and exits. It has no PowerShell
// interpreter and cannot execute Continue, Restore, NetSecurity or the core.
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
    Console.WriteLine("WB08_INERT_CONTINUE_POWERSHELL_STUB");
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

test('WB08 network continuation has a separate builder and fixed seven-program trust anchor', async () => {
  assert.ok(existsSync(builderPath), 'Missing dedicated continuation kit builder');
  const api = await import(builderUrl);
  assert.equal(api.TRUSTED_PLAN.sha256, '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6');
  assert.equal(typeof api.buildAppNetworkContinueKit, 'function');
  assert.equal(typeof api.validateTrustedSevenPrograms, 'function');
});

test('continuation keeps the exact original seven-program plan and rejects altered bytes', async () => {
  const api = await import(builderUrl);
  const raw = readFileSync(planPath);
  const plan = api.validateTrustedSevenPrograms(raw);
  assert.equal(raw.length, 1625);
  assert.equal(sha(raw), api.TRUSTED_PLAN.sha256);
  assert.equal(plan.targetMachine, 'DESKTOP-86A9ATK');
  assert.equal(plan.programs.length, 7);
  assert.equal(plan.programs.reduce((sum, row) => sum + row.bytes, 0), 245706736);
  const r2 = JSON.parse(loadTrustedR2Manifest().raw.toString('utf8'));
  for (const program of plan.programs) {
    const original = r2.entries.find(row => row.path === program.relativePath);
    assert.equal(original?.bytes, program.bytes, program.relativePath);
    assert.equal(original?.sha256, program.sha256, program.relativePath);
  }
  const altered = structuredClone(plan);
  altered.programs[0].relativePath = 'UU/UU.exe';
  assert.throws(() => api.validateTrustedSevenPrograms(Buffer.from(JSON.stringify(altered))), /TRUSTED_PLAN/u);
  assert.throws(() => api.validateTrustedSevenPrograms(Buffer.concat([raw, Buffer.from('\n')])), /TRUSTED_PLAN/u);
});

test('continuation ZIP has six exact members, original source bytes and explicit adoption limits', async t => {
  await fixture(t, async (folder, api) => {
    const previous = oldEvidenceSnapshot();
    const build = await api.buildAppNetworkContinueKit({ outputDirectory: join(folder, 'build') });
    assert.deepEqual(oldEvidenceSnapshot(), previous, 'old builder, package and returned receipts must remain unchanged');
    const archive = build.zipPath;
    assert.deepEqual(readCentralDirectory(archive).map(row => row.name).sort(), names.map(name => archiveRoot + '/' + name).sort());
    const manifest = JSON.parse(readEntry(archive, archiveRoot + '/kit-manifest.json').data.toString('utf8'));
    assert.equal(manifest.action, 'Continue');
    assert.deepEqual(manifest.adoptedOrdinals, [1]);
    assert.deepEqual(manifest.newRuleOrdinals, [2, 3, 4, 5, 6, 7]);
    assert.equal(manifest.recreatesAdoptedRule, false);
    assert.equal(manifest.authenticatesHistoricalBaseline, false);
    assert.equal(manifest.members.length, names.length - 1);
    for (const name of names) {
      const row = readEntry(archive, archiveRoot + '/' + name);
      assert.equal(row.crcAgrees, true, name);
      assert.equal(row.sizeAgrees, true, name);
      if (name !== 'kit-manifest.json') {
        const pin = manifest.members.find(member => member.path === name);
        assert.equal(pin?.sha256, row.sha256, name);
        assert.equal(pin?.bytes, row.bytes, name);
      }
      if (name.endsWith('.cmd')) {
        assert.ok([...row.data].every(byte => byte < 128), name);
        const text = row.data.toString('ascii');
        assert.match(text, /setlocal DisableDelayedExpansion/iu);
        assert.match(text, /%SystemRoot%\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe/u);
        assert.match(text, /-NoProfile -ExecutionPolicy Bypass -File/u);
        assert.ok(text.indexOf('set "continueExit=%errorlevel%"') < text.indexOf('pause'));
        assert.match(text, /exit \/b %continueExit%/u);
        assert.doesNotMatch(text, /-Action Apply|Start-Process|RunAs|netsh/iu);
      }
    }
    const core = readEntry(archive, archiveRoot + '/set-target-app-network.ps1').data;
    assert.deepEqual([...core.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.deepEqual(core, readFileSync(corePath));
    assert.ok(core.toString('utf8').includes(api.TRUSTED_PLAN.sha256));
    assert.match(core.toString('utf8'), /ValidateSet\([^)]*['"]Continue['"]/u);
    assert.deepEqual(readEntry(archive, archiveRoot + '/seven-programs.json').data, readFileSync(planPath));
    const instructions = readEntry(archive, archiveRoot + '/使用说明.txt').data.toString('utf8');
    assert.match(instructions, /旧工具.*原位置.*不动/u);
    assert.match(instructions, /另外.*全新目录/u);
    assert.match(instructions, /UU.*在线/u);
    assert.match(instructions, /管理员.*01.*一次/u);
    assert.match(instructions, /采用.*01.*不是重新创建/u);
    assert.match(instructions, /不认证.*历史.*baseline/u);
    assert.match(instructions, /APPLIED_RULES_READBACK.*退出码 0/u);
    assert.match(instructions, /普通 T.*start-portable\.cmd.*无参数/u);
    assert.match(instructions, /未打开案件/u);
    assert.match(instructions, /新工具.*整个文件夹.*ZIP.*首页截图.*一次回交/u);
    assert.match(instructions, /02.*不要现在运行/u);
    assert.doesNotMatch(instructions, /重新扫描.*3\.85|先运行.*只读核对/u);
    assert.equal(build.bytes, readFileSync(archive).length);
    assert.equal(build.sha256, sha(readFileSync(archive)));
    assert.equal(build.core.sha256, sha(core));
    assert.equal(build.plan.sha256, api.TRUSTED_PLAN.sha256);
    assert.equal(build.firewallModified, false);
    assert.equal(build.productExecuted, false);
    assert.equal(readFileSync(archive + '.sha256.txt', 'utf8'), `${build.sha256}  ${archiveName}\r\n`);
  });
});

test('continuation CLI resolves the active checkout alias and builds reproducible archives', async t => {
  await fixture(t, async (folder, api) => {
    const invocation = join(process.cwd(), 'tools/wb08/build-app-network-continue-kit.mjs');
    const outputDirectory = join(folder, 'cli');
    const run = spawnSync(process.execPath, [existsSync(invocation) ? invocation : builderPath, '--output', outputDirectory], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.ok(existsSync(join(outputDirectory, archiveName)));
    const cli = JSON.parse(run.stdout);
    const repeated = await api.buildAppNetworkContinueKit({ outputDirectory: join(folder, 'repeated') });
    assert.equal(cli.sha256, repeated.sha256);
  });
});

test('continuation builder refuses core, plan and old-root override options before output', async t => {
  await fixture(t, async (folder, api) => {
    const outputDirectory = join(folder, 'rejected');
    for (const key of ['coreScriptPath', 'planPath', 'oldToolRoot']) {
      await assert.rejects(api.buildAppNetworkContinueKit({ outputDirectory, [key]: folder }), /BUILD_OPTION/u);
    }
    assert.equal(existsSync(outputDirectory), false);
  });
});

test('continuation PowerShell stand-in only records argv and returns the requested code', { skip: process.platform !== 'win32' }, async t => {
  await fixture(t, async folder => {
    const fakeRoot = fakePowerShell(folder);
    const log = join(folder, 'args.txt');
    const args = ['-File', join(folder, 'nonexistent.ps1'), '-Action', 'Continue'];
    const run = spawnSync(join(fakeRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), args, { encoding: 'utf8', timeout: 30_000, windowsHide: true, env: { ...process.env, SystemRoot: fakeRoot, WB08_MOCK_LOG: log, WB08_MOCK_EXIT: '2' } });
    assert.ifError(run.error);
    assert.equal(run.status, 2, run.stdout + run.stderr);
    assert.match(run.stdout, /WB08_INERT_CONTINUE_POWERSHELL_STUB/u);
    assert.deepEqual(readFileSync(log, 'utf8').trimEnd().split(/\r?\n/u), args);
  });
});

for (const [name, action] of [['01-接续禁网.cmd', 'Continue'], ['02-恢复本次规则.cmd', 'Restore']]) {
  test(`${name} only invokes an inert mock and preserves exit 0, 1 and 2 in special-character paths`, { skip: process.platform !== 'win32' }, async t => {
    await fixture(t, async (folder, api) => {
      const build = await api.buildAppNetworkContinueKit({ outputDirectory: join(folder, 'build') });
      const kit = join(folder, '接续禁网 & 100% ! 工具');
      extractKit(build.zipPath, kit);
      const fakeRoot = fakePowerShell(folder);
      const log = join(folder, 'args.txt');
      for (const exitCode of [0, 1, 2]) {
        const run = spawnSync(join(process.env.SystemRoot, 'System32/cmd.exe'), ['/d', '/s', '/c', '""%WB08_FIXTURE_COMMAND%""'], {
          encoding: 'utf8', timeout: 30_000, windowsHide: true, windowsVerbatimArguments: true, input: '\r\n',
          env: { ...process.env, SystemRoot: fakeRoot, WB08_FIXTURE_COMMAND: join(kit, name), WB08_MOCK_LOG: log, WB08_MOCK_EXIT: String(exitCode) },
        });
        assert.ifError(run.error);
        assert.equal(run.status, exitCode, run.stdout + run.stderr);
        assert.match(run.stdout, /WB08_INERT_CONTINUE_POWERSHELL_STUB/u);
        const args = readFileSync(log, 'utf8').trimEnd().split(/\r?\n/u);
        assert.equal(realpathSync(args[4]).toLowerCase(), realpathSync(join(kit, 'set-target-app-network.ps1')).toLowerCase());
        args[4] = '<verified-kit-script>';
        assert.deepEqual(args, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '<verified-kit-script>', '-Action', action]);
        assert.equal(existsSync(join(kit, 'state')), false);
        assert.equal(existsSync(join(kit, 'results')), false);
      }
    });
  });
}
