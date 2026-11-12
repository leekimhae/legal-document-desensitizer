import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const builderUrl = new URL('../../tools/wb08/build-final-network-kit.mjs', import.meta.url);
const repo = fileURLToPath(new URL('../..', import.meta.url));
const sourcePath = join(repo, 'tools/wb08/set-target-app-network.ps1');
const originalPlanPath = join(repo, 'artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
const root = 'C:\\Users\\T\\Desktop\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版';
const scope = 'WB08-FINAL-20261112-A1';
const planSha = 'f03f0adeedb76100b611a79e1f2a968953ed960a74dd4f538c669c246339ebb1';
const members = ['01-设置本包禁网.cmd', '99-恢复本包规则.cmd', 'set-target-app-network.ps1', 'seven-programs.json', '使用说明.txt', 'kit-manifest.json'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const quote = value => `'${value.replaceAll("'", "''")}'`;

async function fixture(t, action) {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-final-network-'));
  let passed = false;
  t.after(() => {
    if (!passed) { t.diagnostic('Failed fixture retained: ' + folder); return; }
    assert.equal(dirname(resolve(folder)), resolve(tmpdir()));
    assert.ok(resolve(folder).startsWith(resolve(tmpdir()) + sep + 'wb08-final-network-'));
    rmSync(folder, { recursive: true });
  });
  const api = await import(builderUrl);
  const summary = api.buildFinalNetworkKit({ outputDirectory: join(folder, '应用 & 100% ! 工具') });
  await action({ folder, api, summary, kit: summary.filesDirectory });
  passed = true;
}

test('final candidate application firewall kit has its own immutable builder', async () => {
  assert.ok(existsSync(fileURLToPath(builderUrl)), 'FINAL_NETWORK_BUILDER_MISSING');
  const api = await import(builderUrl);
  assert.equal(typeof api.buildFinalNetworkKit, 'function');
  assert.equal(api.FINAL_PLAN.task, 'WB08-FINAL-20261112-A1');
});

test('final kit fixes the new software path, new namespace and raw plan digest while preserving all seven R2 pins', async t => {
  await fixture(t, ({ kit, summary }) => {
    assert.deepEqual(readdirSync(kit).sort(), members.toSorted());
    const raw = readFileSync(join(kit, 'seven-programs.json'));
    const plan = JSON.parse(raw);
    const original = JSON.parse(readFileSync(originalPlanPath));
    assert.equal(raw.length, 1582); assert.equal(sha(raw), planSha);
    assert.deepEqual(plan, { ...original, task: scope, groupPrefix: scope, softwareRoot: root });
    assert.deepEqual(plan.programs, original.programs);
    assert.equal(plan.targetMachine, 'DESKTOP-86A9ATK');
    assert.equal(plan.trustedR2ManifestSha256, '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b');
    assert.equal(summary.plan.programCount, 7); assert.equal(summary.plan.programBytes, 245706736);
    const manifest = JSON.parse(readFileSync(join(kit, 'kit-manifest.json')));
    assert.deepEqual(manifest.members.map(row => row.path).sort(), members.filter(name => name !== 'kit-manifest.json').sort());
    for (const row of manifest.members) {
      const bytes = readFileSync(join(kit, row.path));
      assert.equal(row.bytes, bytes.length); assert.equal(row.sha256, sha(bytes));
    }
    assert.equal(summary.firewallModified, false); assert.equal(summary.productExecuted, false);
    assert.equal(summary.actualConnectivityTested, false);
    assert.ok(Object.values(summary.gates).every(value => value === false));
  });
});

test('derived core changes only plan task/group/anchor and the five old evidence references', async t => {
  await fixture(t, ({ api, kit, summary }) => {
    const original = readFileSync(sourcePath);
    const derived = readFileSync(join(kit, 'set-target-app-network.ps1'));
    assert.equal(sha(original), '59a5da5e76d15f1adb2601fd53e314e5f5fdb189b7a0c21b328eef8d5d597529');
    assert.deepEqual([...derived.subarray(0, 3)], [239, 187, 191]);
    const derivation = JSON.parse(readFileSync(join(dirname(kit), 'core-derivation.json')));
    assert.deepEqual(derivation.changes.map(change => change.function), ['Get-WB08NetworkSetupPlan', 'Get-WB08NetworkSetupLegacyEvidence']);
    let restored = derived.toString('utf8');
    for (const change of derivation.changes) restored = restored.replace(change.after, change.before);
    assert.equal(restored, original.toString('utf8'), 'entire remaining state machine and path logic is byte-identical');
    const planChange = derivation.changes[0];
    assert.equal(planChange.after, planChange.before
      .replace('2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6', planSha)
      .replaceAll('WB08-APP-NETWORK-20261112-R2', scope));
    const evidenceChange = derivation.changes[1];
    assert.equal((evidenceChange.before.match(/relativePath =/gu) ?? []).length, 5);
    assert.equal(evidenceChange.after.replaceAll('\r\n', '\n'), [
      'function Get-WB08NetworkSetupLegacyEvidence {', '    return [pscustomobject]@{',
      "        root = '" + root + "'", '        files = @()', '    }', '}',
    ].join('\n'));
    for (const old of ['wb-08-禁网', 'run-Apply-20261112-085805']) assert.ok(!derived.toString('utf8').includes(old));
    assert.equal(summary.derivedCore.sha256, sha(derived));
    assert.throws(() => api.deriveFinalNetworkCore(Buffer.concat([original, Buffer.from('\n')])), /REVIEWED_SOURCE_CORE_SHA256/u);
  });
});

test('builder rejects option overrides and existing output without modifying any existing member', async t => {
  await fixture(t, ({ folder, api, kit }) => {
    const before = sha(readFileSync(sourcePath));
    assert.throws(() => api.buildFinalNetworkKit({ outputDirectory: join(folder, 'invalid'), softwareRoot: 'C:\\UU' }), /BUILD_OPTION_NOT_ALLOWED/u);
    assert.equal(existsSync(join(folder, 'invalid')), false);
    assert.throws(() => api.buildFinalNetworkKit({ outputDirectory: dirname(kit) }), /NEW_OUTPUT_DIRECTORY_REQUIRED/u);
    assert.equal(sha(readFileSync(sourcePath)), before);
  });
});

function runPs(engine, script, folder) {
  const path = join(folder, 'harness.ps1'); writeFileSync(path, '\uFEFF' + script, 'utf8');
  const run = spawnSync(engine, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path], {
    encoding: 'utf8', windowsHide: true, timeout: 60000,
  });
  assert.ifError(run.error); assert.equal(run.status, 0, run.stdout + run.stderr);
  return run;
}

for (const engine of ['powershell.exe', 'pwsh.exe']) {
  test(`${engine}: new-plan AST, raw digest and default Inspect remain compatible`, async t => {
    await fixture(t, ({ folder, kit }) => {
      const output = join(folder, 'ast.json');
      runPs(engine, `
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile(${quote(join(kit, 'set-target-app-network.ps1'))},[ref]$tokens,[ref]$errors)
if(@($errors).Count -ne 0){throw ($errors|Out-String)}
. ${quote(join(kit, 'set-target-app-network.ps1'))}
if($Action -cne 'Inspect'){throw 'DEFAULT_ACTION_CHANGED'}
$trusted=Get-WB08NetworkSetupPlan
$evidence=Get-WB08NetworkSetupLegacyEvidence
[IO.File]::AppendAllText(${quote(join(kit, 'seven-programs.json'))},[Environment]::NewLine)
$tamperRejected=$false
try{Get-WB08NetworkSetupPlan|Out-Null}catch{if($_.Exception.Message -ceq 'TRUSTED_SEVEN_PROGRAM_PLAN_DIGEST_MISMATCH'){$tamperRejected=$true}else{throw}}
[IO.File]::WriteAllText(${quote(output)},([ordered]@{engine=$PSVersionTable.PSVersion.ToString();action=$Action;trusted=$trusted;evidence=$evidence;tamperRejected=$tamperRejected}|ConvertTo-Json -Depth 30))
`, folder);
      const actual = JSON.parse(readFileSync(output, 'utf8'));
      assert.equal(actual.action, 'Inspect'); assert.equal(actual.trusted.sha256, planSha);
      assert.equal(actual.trusted.plan.task, scope); assert.equal(actual.trusted.plan.softwareRoot, root);
      assert.equal(actual.tamperRejected, true);
      assert.deepEqual(actual.evidence, { root, files: [] });
      assert.equal(existsSync(join(kit, 'state')), false); assert.equal(existsSync(join(kit, 'results')), false);
    });
  });
}

// All provider APIs below are memory mocks. The private adapter only changes
// the synthetic software path/bytes; public scripts have no target override.
function mockHarness({ kit, folder }, scenario) {
  const app = join(folder, 'inert software'); mkdirSync(app);
  const testPlan = JSON.parse(readFileSync(join(kit, 'seven-programs.json')));
  const pinPaths = [];
  testPlan.softwareRoot = app;
  for (const [index, pin] of testPlan.programs.entries()) {
    const path = join(app, pin.relativePath); mkdirSync(dirname(path), { recursive: true });
    const data = Buffer.from('inert synthetic bytes never executed ' + index); writeFileSync(path, data);
    pin.bytes = data.length; pin.sha256 = sha(data); pinPaths.push({ path, sha256: sha(data) });
  }
  const testPlanPath = join(folder, 'test-adapter-plan.json'); writeFileSync(testPlanPath, JSON.stringify(testPlan));
  const output = join(folder, 'mock-result.json');
  const script = `
$ErrorActionPreference='Stop'
Import-Module Microsoft.PowerShell.Management,Microsoft.PowerShell.Utility
$PSModuleAutoLoadingPreference='None'
. ${quote(join(kit, 'set-target-app-network.ps1'))}
$script:Trusted=Get-WB08NetworkSetupPlan
if($script:Trusted.sha256 -cne '${planSha}' -or $script:Trusted.plan.task -cne '${scope}' -or $script:Trusted.plan.softwareRoot -cne ${quote(root)}){throw 'PUBLIC_PLAN_NOT_FIXED'}
$script:Plan=[IO.File]::ReadAllText(${quote(testPlanPath)})|ConvertFrom-Json
$script:Rules=@();$script:Creates=@();$script:Removes=@();$script:Queries=@()
$script:Unrelated=[pscustomobject]@{Name='UU-KEEP';Group='unrelated';Program='C:\\UU\\UU.exe'}
function Get-WB08NetworkSetupPlan {[pscustomobject]@{plan=$script:Plan;sha256=$script:Trusted.sha256}}
function Get-WB08NetworkSetupLegacyEvidence {[pscustomobject]@{root=$script:Plan.softwareRoot;files=@()}}
function Get-WB08NetworkSetupIdentity {[pscustomobject]@{name='SYNTHETIC\\tester';machine='DESKTOP-86A9ATK';isAdministrator=$true}}
function Get-WB08FwProfiles {
 foreach($name in @('Domain','Private','Public')){[pscustomobject]@{Name=$name;Enabled='True';DefaultOutboundAction='Allow';AllowLocalFirewallRules='True'}}
}
function Get-WB08FwRules {param($Store)
 $script:Queries+=@($Store);$script:Unrelated
 foreach($row in $script:Rules){$row.rule.PSObject.Copy()}
}
function Get-WB08FwProgramAssociations {param($Store,$Programs)}
function Get-WB08FwSnapshot {param($Rule)
 $row=@($script:Rules|Where-Object{$_.rule.Name -ceq $Rule.Name})
 if($row.Count -ne 1){throw 'MEMORY_SNAPSHOT_REQUIRED'}
 $copy=($row[0]|ConvertTo-Json -Depth 30)|ConvertFrom-Json;$copy.rule=$Rule;$copy
}
function New-NetFirewallRule {
 param($Name,$DisplayName,$Group,$Program,$Direction,$Action,$Enabled,$Profile,$PolicyStore,$Description,$ErrorAction)
 if($PolicyStore -cne 'PersistentStore' -or $Group -cne '${scope}' -or $Direction -cne 'Outbound' -or $Action -cne 'Block' -or [string]$Enabled -ne 'True' -or [string]$Profile -ne 'Any'){throw 'UNSAFE_MEMORY_CREATE'}
 $expected=@(Get-WB08Specifications $script:Plan|Where-Object{$_.name -ceq $Name})
 if($expected.Count -ne 1 -or $expected[0].program -cne $Program){throw 'MEMORY_CREATE_OUTSIDE_NEW_PLAN'}
 $script:Creates+=@($Name)
 $rule=[pscustomobject]@{Name=$Name;DisplayName=$DisplayName;Group=$Group;Description=$Description;Enabled='True';Profile='Any';Direction='Outbound';Action='Block';Status='dynamic-ok'}
 $filters=[pscustomobject]@{application=@([pscustomobject]@{Program=$Program;Package='Any'});address=@([pscustomobject]@{LocalAddress='Any';RemoteAddress='Any'});
 port=@([pscustomobject]@{Protocol='Any';LocalPort='Any';RemotePort='Any';IcmpType='Any'});service=@([pscustomobject]@{Service='Any'});
 interface=@([pscustomobject]@{InterfaceAlias='Any'});interfaceType=@([pscustomobject]@{InterfaceType='Any'});
 security=@([pscustomobject]@{Authentication='NotRequired';Encryption='NotRequired';OverrideBlockRules=$false;LocalUser='Any';RemoteUser='Any';RemoteMachine='Any'})}
 $script:Rules+=@([pscustomobject]@{rule=$rule;filters=$filters});$rule
}
function Remove-NetFirewallRule {param($Name,$PolicyStore,$ErrorAction)
 if($PolicyStore -cne 'PersistentStore' -or $Name -notmatch '^WB08-FINAL-20261112-A1-0[1-7]$'){throw 'UNSAFE_MEMORY_REMOVE'}
 $script:Removes+=@($Name);$script:Rules=@($script:Rules|Where-Object{$_.rule.Name -cne $Name})
}
function Get-NetFirewallRule {throw 'REAL_FIREWALL_READ_FORBIDDEN'}
function Get-NetFirewallProfile {throw 'REAL_FIREWALL_READ_FORBIDDEN'}
function Set-NetFirewallProfile {throw 'GLOBAL_PROFILE_MUTATION_FORBIDDEN'}
function Set-NetFirewallRule {throw 'EXISTING_RULE_MUTATION_FORBIDDEN'}
$first=Invoke-WB08TargetAppNetwork -Action $(if('${scenario}' -eq 'inspect'){$Action}else{'Apply'})
$second=$null
if('${scenario}' -ne 'inspect'){
 if('${scenario}' -eq 'external-change'){$script:Rules[6].filters.security[0].RemoteMachine='changed externally'}
 $second=Invoke-WB08TargetAppNetwork -Action Restore
}
[IO.File]::WriteAllText(${quote(output)},([ordered]@{first=$first;second=$second;creates=@($script:Creates);removes=@($script:Removes);remaining=@($script:Rules);unrelated=$script:Unrelated;queries=@($script:Queries)}|ConvertTo-Json -Depth 40))
`;
  return { script, output, pinPaths };
}

for (const engine of ['powershell.exe', 'pwsh.exe']) {
  for (const scenario of ['round-trip', 'external-change', 'inspect']) {
    test(`${engine}: ${scenario} uses only mocked firewall APIs and preserves new namespace, pins and UU`, async t => {
      await fixture(t, args => {
        const { script, output, pinPaths } = mockHarness(args, scenario);
        runPs(engine, script, args.folder);
        const actual = JSON.parse(readFileSync(output, 'utf8'));
        const reports = readdirSync(join(args.kit, 'results')).map(run => JSON.parse(readFileSync(join(args.kit, 'results', run, 'report.json'))));
        assert.equal(actual.first, 0, JSON.stringify(reports));
        const expectedNames = Array.from({ length: 7 }, (_, index) => scope + '-0' + (index + 1));
        if (scenario === 'inspect') {
          assert.deepEqual(actual.creates, []); assert.deepEqual(actual.removes, []);
          assert.equal(actual.second, null); assert.equal(existsSync(join(args.kit, 'state')), false);
          assert.equal(reports[0].status, 'INSPECTED_RULES_ONLY'); assert.equal(reports[0].inspect.queriesComplete, true);
          assert.deepEqual(reports[0].inspect.evidence, []);
        } else {
          assert.deepEqual(actual.creates, expectedNames);
          assert.equal(reports[0].status, 'APPLIED_RULES_READBACK');
          if (scenario === 'round-trip') {
            assert.equal(actual.second, 0, JSON.stringify(reports)); assert.deepEqual(actual.removes, expectedNames);
            assert.deepEqual(actual.remaining, []); assert.equal(reports[1].status, 'RESTORED_RULES_READBACK');
          } else {
            assert.notEqual(actual.second, 0); assert.deepEqual(actual.removes, []); assert.equal(actual.remaining.length, 7);
            assert.notEqual(reports[1].status, 'RESTORED_RULES_READBACK');
          }
          const state = JSON.parse(readFileSync(join(args.kit, 'state/state.json')));
          assert.equal(state.planSha256, planSha); assert.equal(state.scope.task, scope);
          assert.equal(state.scope.groupPrefix, scope);
        }
        assert.deepEqual(actual.unrelated, { Name: 'UU-KEEP', Group: 'unrelated', Program: 'C:\\UU\\UU.exe' });
        for (const pin of pinPaths) assert.equal(sha(readFileSync(pin.path)), pin.sha256);
        for (const report of reports) {
          assert.equal(report.planSha256, planSha); assert.equal(report.productExecuted, false);
          assert.equal(report.globalProfilesChanged, false); assert.equal(report.actualConnectivityTested, false);
          assert.ok(Object.values(report.gates).every(value => value === false));
        }
      });
    });
  }
}

function inertPowerShell(folder) {
  const fakeRoot = join(folder, 'fake-system');
  const binary = join(fakeRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'); mkdirSync(dirname(binary), { recursive: true });
  const source = join(folder, 'InertPowerShell.cs');
  writeFileSync(source, `using System;using System.IO;using System.Text;
class InertPowerShell {static int Main(string[] args){File.WriteAllLines(Environment.GetEnvironmentVariable("WB08_MOCK_LOG"),args,new UTF8Encoding(false));Console.WriteLine("WB08_INERT_ARGV_ONLY");return Int32.Parse(Environment.GetEnvironmentVariable("WB08_MOCK_EXIT"));}}`);
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  assert.ok(existsSync(compiler));
  const run = spawnSync(compiler, ['/nologo', '/target:exe', '/out:' + binary, source], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.ifError(run.error); assert.equal(run.status, 0, run.stdout + run.stderr);
  return fakeRoot;
}

for (const [name, action] of [['01-设置本包禁网.cmd', 'Apply'], ['99-恢复本包规则.cmd', 'Restore']]) {
  test(`${name}: ASCII command preserves true exit codes and arguments in special-character paths`, async t => {
    await fixture(t, ({ folder, kit }) => {
      const command = readFileSync(join(kit, name));
      assert.ok(command.every(value => value < 128)); assert.ok(command.toString('ascii').includes('DisableDelayedExpansion'));
      const fakeRoot = inertPowerShell(folder); const output = join(folder, 'argv.txt');
      for (const code of [0, 1, 2]) {
        const run = spawnSync(join(process.env.SystemRoot, 'System32/cmd.exe'), ['/d', '/s', '/c', '""%WB08_FIXTURE_COMMAND%""'], {
          encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true, input: '\r\n', timeout: 30000,
          env: { ...process.env, SystemRoot: fakeRoot, WB08_FIXTURE_COMMAND: join(kit, name), WB08_MOCK_LOG: output, WB08_MOCK_EXIT: String(code) },
        });
        assert.ifError(run.error); assert.equal(run.status, code, run.stdout + run.stderr); assert.match(run.stdout, /WB08_INERT_ARGV_ONLY/u);
        const args = readFileSync(output, 'utf8').trimEnd().split(/\r?\n/u);
        assert.equal(realpathSync(args[4]).toLowerCase(), realpathSync(join(kit, 'set-target-app-network.ps1')).toLowerCase());
        args[4] = '<verified-script>';
        assert.deepEqual(args, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '<verified-script>', '-Action', action]);
        assert.equal(existsSync(join(kit, 'state')), false); assert.equal(existsSync(join(kit, 'results')), false);
      }
    });
  });
}
