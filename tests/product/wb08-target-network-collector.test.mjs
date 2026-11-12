import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const source = resolve(repo, 'tools/wb08/collect-target-network.ps1');
const group = 'WB08-OCR-DIAG-20261109';
const app = 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版';
const programs = ['runtime/electron/electron.exe', '.runtime/python/python.exe', '.runtime/mineru-3.4.5-cpu/python/python.exe',
  'out/native/MineruHost.exe', 'out/native/SidecarHost.exe', 'out/native/PathBroker.exe', 'out/native/SecretPrompt.exe']
  .map(member => app + '\\' + member.replaceAll('/', '\\'));
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const reportName = 'WB08-network-state-00000000000000000000000000000001.json';
const packageRoot = resolve(repo, 'artifacts/WB-08/target-network-20261112/package');
const zipPath = join(packageRoot, 'WB08-应用禁网现状查看-20261112.zip');

function makeRule(name, ruleGroup = 'unrelated') {
  return { Name: name, Group: ruleGroup, Enabled: 'True', Direction: 'Outbound', Action: 'Block', Profile: 'Any', PolicyStoreSourceType: 'Local' };
}

function invoke(engine, { rules = [], filters = [], failure = '', existing = false, link = false } = {}) {
  assert.ok(existsSync(source), 'the read-only collector source must exist');
  const root = mkdtempSync(join(tmpdir(), 'wb08-network-collector-'));
  const desktop = join(root, '合成桌面');
  const realDesktop = join(root, '真实测试桌面');
  if (link) { mkdirSync(realDesktop); symlinkSync(realDesktop, desktop, 'junction'); } else mkdirSync(desktop);
  const protectedFile = join(root, '不可执行的产品.ps1');
  writeFileSync(protectedFile, 'throw "PRODUCT_MUST_NEVER_RUN"\n');
  const protectedHash = sha(readFileSync(protectedFile));
  const fixture = join(root, 'fixture.json');
  writeFileSync(fixture, JSON.stringify({ rules, filters, failure }));
  const output = join(desktop, reportName);
  if (existing) writeFileSync(output, 'preserved-original-report');
  const wrapper = join(root, 'fixture.ps1');
  writeFileSync(wrapper, '\uFEFF' + `
$ErrorActionPreference='Stop'
. ${quote(source)}
$script:Fixture=Get-Content -LiteralPath ${quote(fixture)} -Raw -Encoding UTF8 | ConvertFrom-Json
function Get-WB08NetworkDesktopPath { ${quote(desktop)} }
function Get-WB08NetworkReportName { ${quote(reportName)} }
function Get-WB08NetworkIdentity { [pscustomobject]@{name='SYNTHETIC\\ordinary';isAdministrator=$false} }
function Get-CimInstance {
 param($ClassName,$Filter,$Property,$ErrorAction)
 if($ClassName -ne 'Win32_Process' -or $Filter -ne ('ProcessId='+$PID)){throw 'UNSCOPED_CIM_QUERY'}
 if($script:Fixture.failure -eq 'cim'){throw 'synthetic CIM access denied'}
 [pscustomobject]@{ProcessId=$PID;SessionId=3}
}
function Get-NetFirewallProfile {
 param($PolicyStore,$ErrorAction)
 if($PolicyStore -ne 'ActiveStore'){throw 'NOT_ACTIVE_STORE'}
 if($script:Fixture.failure -eq 'profiles'){throw 'synthetic profile query denied'}
 if($script:Fixture.failure -eq 'emptyProfiles'){return}
 [pscustomobject]@{Name='Domain';Enabled=$true;DefaultOutboundAction='Allow';AllowLocalFirewallRules=$true}
}
function Get-NetFirewallRule {
 param([Parameter(ValueFromPipeline)]$InputObject,$PolicyStore)
 process {
  if($script:Fixture.failure -eq 'rules'){throw 'synthetic rule query denied'}
  if($null -ne $InputObject){
   if($script:Fixture.failure -eq 'association'){throw 'synthetic association query denied'}
   @($script:Fixture.rules | Where-Object {$_.Name -eq $InputObject.MockName})
  }else{
   if($PolicyStore -ne 'ActiveStore'){throw 'NOT_ACTIVE_STORE'}
   $script:Fixture.rules
  }
 }
}
function Get-NetFirewallApplicationFilter {
 param([Parameter(ValueFromPipeline)]$InputObject,$PolicyStore)
 process {
  if($script:Fixture.failure -eq 'filters'){throw 'synthetic filter query denied'}
  if($null -ne $InputObject){@($script:Fixture.filters | Where-Object {$_.MockName -eq $InputObject.Name})}
  else {if($PolicyStore -ne 'ActiveStore'){throw 'NOT_ACTIVE_STORE'};$script:Fixture.filters}
 }
}
function New-NetFirewallRule { throw 'MUTATION_FORBIDDEN' }
function Set-NetFirewallRule { throw 'MUTATION_FORBIDDEN' }
function Remove-NetFirewallRule { throw 'MUTATION_FORBIDDEN' }
$result=Invoke-WB08TargetNetworkCollector
exit $result
`, 'utf8');
  try {
    const result = spawnSync(engine, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', wrapper],
      { encoding: 'utf8', timeout: 30000, windowsHide: true });
    assert.ifError(result.error);
    assert.equal(sha(readFileSync(protectedFile)), protectedHash, 'unrelated product bytes must remain unchanged');
    const files = readdirSync(link ? realDesktop : desktop);
    assert.deepEqual(files, link ? [] : [reportName], 'the collector may create only its report');
    const raw = existsSync(output) ? readFileSync(output) : undefined;
    if (existing) assert.equal(raw.toString('utf8'), 'preserved-original-report', 'CreateNew must refuse replacement');
    const report = !existing && raw ? JSON.parse(raw.toString('utf8').replace(/^\uFEFF/u, '')) : undefined;
    if (report) {
      assert.equal(report.productExecuted, false);
      assert.equal(report.firewallChanged, false);
      assert.deepEqual(report.expectedPrograms, programs);
      assert.equal(report.identity.name, 'SYNTHETIC\\ordinary');
      assert.equal(report.identity.isAdministrator, false);
      if (report.process) assert.equal(report.process.sessionId, 3);
    }
    return { result, report };
  } finally {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(root.startsWith(join(tmpdir(), 'wb08-network-collector-')));
    rmSync(root, { recursive: true, force: true });
  }
}

test('network collector exists, has UTF8 BOM, and contains only read-only firewall commands', () => {
  assert.ok(existsSync(source), 'the read-only collector source must exist');
  const raw = readFileSync(source);
  assert.equal(raw.subarray(0, 3).toString('hex'), 'efbbbf');
  assert.doesNotMatch(raw.toString('utf8'), /\b(?:New|Set|Remove|Enable|Disable|Rename|Copy)-NetFirewall\w*|Start-Process|Invoke-Expression|Invoke-WebRequest/iu);
});

for (const engine of ['powershell.exe', 'pwsh.exe']) {
  test(`${engine}: AST parsing accepts the collector and limits commands to reads and data handling`, () => {
    const command = `$tokens=$null;$parseErrors=$null;$tree=[Management.Automation.Language.Parser]::ParseFile(${quote(source)},[ref]$tokens,[ref]$parseErrors); if($parseErrors.Count){throw ($parseErrors | Out-String)}; $tree.FindAll({param($node)$node -is [Management.Automation.Language.CommandAst]},$true) | ForEach-Object {$_.GetCommandName()} | ConvertTo-Json`;
    const result = spawnSync(engine, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const commands = JSON.parse(result.stdout.replace(/^\uFEFF/u, ''));
    for (const name of commands) assert.match(name, /^(?:Get-WB08\w+|Assert-WB08\w+|ConvertTo-WB08\w+|Invoke-WB08TargetNetworkCollector|Set-StrictMode|Get-Item|Get-CimInstance|Get-NetFirewall(?:Profile|Rule|ApplicationFilter)|ForEach-Object|ConvertTo-Json|Write-Host)$/u, name);
  });
  test(`${engine}: zero relevant rules is OK after successful queries`, () => {
    const { result, report } = invoke(engine);
    assert.equal(result.status, 0, result.stdout + result.stderr + JSON.stringify(report.errors));
    assert.equal(report.status, 'OK');
    assert.equal(report.profiles.length, 1);
    assert.deepEqual(report.dedicatedRules, []);
    assert.deepEqual(report.programRules, []);
    assert.deepEqual(report.errors, []);
  });
  test(`${engine}: dedicated group and name-prefix collisions outside the app remain visible`, () => {
    const rules = [makeRule('foreign-owned', group), makeRule(group + '-unexpected'), makeRule('private-unrelated')];
    const filters = rules.map(rule => ({ MockName: rule.Name, Program: 'C:\\unrelated\\' + rule.Name + '.exe' }));
    const { result, report } = invoke(engine, { rules, filters });
    assert.equal(result.status, 0, result.stdout + result.stderr + JSON.stringify(report.errors));
    assert.deepEqual(report.dedicatedRules.map(row => row.Name), ['foreign-owned', group + '-unexpected']);
    assert.deepEqual(report.programRules, []);
    assert.equal(JSON.stringify(report).includes('private-unrelated'), false, 'unrelated machine rules must not be exported');
    assert.equal(report.dedicatedRules[0].Program, 'C:\\unrelated\\foreign-owned.exe');
  });
  test(`${engine}: program associations include exactly the seven fixed paths`, () => {
    const rules = [...programs.map((_, index) => makeRule('program-' + index)), makeRule('outside-prefix-lookalike'), makeRule('other-executable')];
    const filters = [...programs.map((Program, index) => ({ MockName: 'program-' + index, Program: index === 0 ? Program.toUpperCase() : Program })),
      { MockName: 'outside-prefix-lookalike', Program: programs[0] + '.other.exe' },
      { MockName: 'other-executable', Program: app + '\\other.exe' }];
    const { result, report } = invoke(engine, { rules, filters });
    assert.equal(result.status, 0, result.stdout + result.stderr + JSON.stringify(report.errors));
    assert.deepEqual(report.dedicatedRules, []);
    assert.equal(report.programRules.length, 7);
    assert.deepEqual(report.programRules.map(row => row.Name), programs.map((_, index) => 'program-' + index));
    assert.deepEqual(Object.keys(report.programRules[0]).sort(), ['Name', 'Group', 'Enabled', 'Direction', 'Action', 'Profile', 'Program', 'PolicyStoreSourceType'].sort());
    assert.equal(JSON.stringify(report).includes('outside-prefix-lookalike'), false);
    assert.equal(JSON.stringify(report).includes('other-executable'), false);
  });
  for (const failure of ['cim', 'profiles', 'emptyProfiles', 'rules', 'filters', 'association']) {
    test(`${engine}: ${failure} errors keep an ERROR report and fail`, () => {
      const rules = [makeRule('matched')];
      const filters = [{ MockName: 'matched', Program: programs[0] }];
      const { result, report } = invoke(engine, { rules, filters, failure });
      assert.notEqual(result.status, 0);
      assert.equal(report.status, 'ERROR');
      assert.equal(report.errors.length, 1);
      assert.ok(report.errors[0].stage);
    });
  }
  test(`${engine}: existing output is refused without replacement`, () => {
    const { result, report } = invoke(engine, { existing: true });
    assert.notEqual(result.status, 0);
    assert.equal(report, undefined);
  });
  test(`${engine}: reparse desktop is refused without creating output`, () => {
    const { result, report } = invoke(engine, { link: true });
    assert.notEqual(result.status, 0);
    assert.equal(report, undefined);
  });
}

test('delivered ZIP contains only the three pinned viewer files with matching CRC/SHA', () => {
  assert.ok(existsSync(zipPath), 'the three-member read-only viewer package must exist');
  const expected = ['01-run.cmd', 'collect-target-network.ps1', '使用说明.txt'];
  const entries = readCentralDirectory(zipPath);
  assert.deepEqual(entries.map(entry => entry.name).sort(), [...expected].sort());
  const build = JSON.parse(readFileSync(join(packageRoot, 'build-summary.json'), 'utf8'));
  for (const name of expected) {
    const entry = readEntry(zipPath, name);
    assert.ok(entry.crcAgrees && entry.sizeAgrees, name);
    assert.equal(entry.sha256, sha(entry.data));
    assert.equal(entry.sha256, build.members.find(row => row.path === name).sha256);
    assert.deepEqual(entry.data, readFileSync(join(packageRoot, 'files', name)));
    if (name.endsWith('.ps1')) assert.deepEqual(entry.data, readFileSync(source));
    if (name !== '01-run.cmd') assert.equal(entry.data.subarray(0, 3).toString('hex'), 'efbbbf');
  }
  const raw = readFileSync(zipPath);
  assert.equal(raw.length, build.zip.bytes);
  assert.equal(sha(raw), build.zip.sha256);
  const cmd = readEntry(zipPath, '01-run.cmd').data;
  assert.ok([...cmd].every(byte => byte < 128), 'CMD is ASCII without BOM for Windows CMD compatibility');
  assert.match(cmd.toString('ascii'), /setlocal DisableDelayedExpansion/u);
  assert.match(cmd.toString('ascii'), /"%SystemRoot%\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe" -NoProfile -ExecutionPolicy Bypass/u);
  assert.ok(cmd.indexOf('set "networkExit=%errorlevel%"') < cmd.indexOf('pause'));
  assert.match(cmd.toString('ascii'), /exit \/b %networkExit%/u);
});

test('system CMD entry preserves its PowerShell exit code through pause and special-character paths', () => {
  assert.ok(existsSync(zipPath), 'the read-only viewer package must exist');
  const root = mkdtempSync(join(tmpdir(), 'wb08-network-launcher-'));
  const kit = join(root, '核对 & 100% ! 工具');
  mkdirSync(kit);
  writeFileSync(join(kit, '01-run.cmd'), readEntry(zipPath, '01-run.cmd').data);
  writeFileSync(join(kit, 'collect-target-network.ps1'), '\uFEFFWrite-Host "MOCK_ONLY"\r\nexit 17\r\n', 'utf8');
  try {
    const result = spawnSync(join(process.env.SystemRoot, 'System32', 'cmd.exe'), ['/d', '/s', '/c', '""%WB08_NETWORK_FIXTURE_COMMAND%""'], {
      encoding: 'utf8', timeout: 30000, windowsHide: true, windowsVerbatimArguments: true, input: '\r\n',
      env: { ...process.env, WB08_NETWORK_FIXTURE_COMMAND: join(kit, '01-run.cmd') },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 17, result.stdout + result.stderr);
    assert.match(result.stdout, /MOCK_ONLY/u);
  } finally {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(root.startsWith(join(tmpdir(), 'wb08-network-launcher-')));
    rmSync(root, { recursive: true, force: true });
  }
});
