import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const builder = new URL('../../tools/wb08/build-vm-acceptance-kit.mjs', import.meta.url);
const repo = fileURLToPath(new URL('../..', import.meta.url));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const task = 'WB08-VM-ACCEPTANCE-20261113';
const group = 'WB08-VM-20261113-A1';
const machine = 'DESKTOP-NTBK127';
const oldInputs = [
  'tools/wb08/build-final-network-kit.mjs', 'tools/wb08/build-final-result-collector.mjs',
  'tools/wb08/set-target-app-network.ps1',
  'artifacts/WB-08/final-closeout-20261112/network-kit/files/set-target-app-network.ps1',
  'artifacts/WB-08/final-closeout-20261112/network-kit/files/seven-programs.json',
  'artifacts/WB-08/final-closeout-20261112/result-collector/files/collect-final-results.ps1',
];
const snapshot = () => Object.fromEntries(oldInputs.map(path => [path, sha(readFileSync(join(repo, path)))]));
async function fixture(t, action) {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-vm-kit-'));
  t.after(() => { assert.equal(dirname(resolve(folder)), resolve(tmpdir())); rmSync(folder, { recursive: true, force: true }); });
  const api = await import(builder);
  const before = snapshot();
  const summary = await api.buildVmAcceptanceKit({ outputDirectory: join(folder, 'kit') });
  assert.deepEqual(snapshot(), before, 'ORIGINAL_T_INPUTS_CHANGED');
  await action({ api, folder, summary, net: join(summary.filesDirectory, '工具/应用禁网'), collector: join(summary.filesDirectory, '工具/收集结果') });
}
function runPs(engine, folder, body) {
  const script = join(folder, 'check-' + createHash('sha256').update(body).digest('hex').slice(0, 12) + '.ps1');
  writeFileSync(script, '\uFEFF$ErrorActionPreference="Stop"\n' + body, 'utf8');
  const result = spawnSync(engine, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
  return result.stdout;
}

function firewallMock(f, scenario) {
  const app = join(f.folder, 'inert-app'); mkdirSync(app);
  const plan = JSON.parse(readFileSync(join(f.net, 'seven-programs.json')));
  plan.softwareRoot = app;
  for (const [i, pin] of plan.programs.entries()) {
    const path = join(app, pin.relativePath); mkdirSync(dirname(path), { recursive: true });
    const raw = Buffer.from('INERT-NOT-EXECUTABLE-' + i); writeFileSync(path, raw);
    pin.bytes = raw.length; pin.sha256 = sha(raw);
  }
  const planPath = join(f.folder, 'synthetic-plan.json'); writeFileSync(planPath, JSON.stringify(plan));
  const output = join(f.folder, 'firewall-observation.json');
  const script = `
Import-Module Microsoft.PowerShell.Management,Microsoft.PowerShell.Utility
$PSModuleAutoLoadingPreference='None'
. ${quote(join(f.net, 'set-target-app-network.ps1'))}
$script:Public=Get-WB08NetworkSetupPlan
$script:Plan=[IO.File]::ReadAllText(${quote(planPath)})|ConvertFrom-Json
$script:Rules=@();$script:Creates=@();$script:Removes=@()
$script:Unrelated=@([pscustomobject]@{Name='UU-KEEP';Group='unrelated';Program='C:\\UU\\UU.exe'},[pscustomobject]@{Name='WB08-FINAL-20261112-A1-01';Group='WB08-FINAL-20261112-A1';Program='C:\\Users\\T\\old.exe'})
function Get-WB08NetworkSetupPlan {[pscustomobject]@{plan=$script:Plan;sha256=$script:Public.sha256}}
function Get-WB08NetworkSetupLegacyEvidence {[pscustomobject]@{root=$script:Plan.softwareRoot;files=@()}}
function Get-WB08NetworkSetupIdentity {[pscustomobject]@{name='${machine}\\小李';machine='${scenario === 'wrong-machine' ? 'OTHER' : machine}';isAdministrator=$${scenario === 'non-admin' ? 'false' : 'true'}}}
function Get-WB08FwProfiles {foreach($n in @('Domain','Private','Public')){[pscustomobject]@{Name=$n;Enabled='True';DefaultOutboundAction='Allow';AllowLocalFirewallRules='True'}}}
function Get-WB08FwRules {param($Store) $script:Unrelated;foreach($r in $script:Rules){$r.rule.PSObject.Copy()}}
function Get-WB08FwProgramAssociations {param($Store,$Programs)}
function Get-WB08FwSnapshot {param($Rule) $r=@($script:Rules|Where-Object{$_.rule.Name -ceq $Rule.Name});if($r.Count -ne 1){throw 'MEMORY_SNAPSHOT_ONLY'};$copy=($r[0]|ConvertTo-Json -Depth 30)|ConvertFrom-Json;$copy.rule=$Rule;$copy}
function New-NetFirewallRule {
 param($Name,$DisplayName,$Group,$Program,$Direction,$Action,$Enabled,$Profile,$PolicyStore,$Description,$ErrorAction)
 if($PolicyStore -cne 'PersistentStore' -or $Group -cne '${group}' -or $Direction -cne 'Outbound' -or $Action -cne 'Block' -or [string]$Enabled -cne 'True' -or [string]$Profile -cne 'Any'){throw 'UNSAFE_MEMORY_CREATE'}
 $expected=@(Get-WB08Specifications $script:Plan|Where-Object{$_.name -ceq $Name})
 if($expected.Count -ne 1 -or $expected[0].program -cne $Program){throw 'OUTSIDE_VM_PINNED_PROGRAMS'}
 $script:Creates+=@($Name)
 $rule=[pscustomobject]@{Name=$Name;DisplayName=$DisplayName;Group=$Group;Description=$Description;Enabled='True';Profile='Any';Direction='Outbound';Action='Block';Status='dynamic-ok'}
 $filters=[pscustomobject]@{application=@([pscustomobject]@{Program=$Program;Package='Any'});address=@([pscustomobject]@{LocalAddress='Any';RemoteAddress='Any'});port=@([pscustomobject]@{Protocol='Any';LocalPort='Any';RemotePort='Any';IcmpType='Any'});service=@([pscustomobject]@{Service='Any'});interface=@([pscustomobject]@{InterfaceAlias='Any'});interfaceType=@([pscustomobject]@{InterfaceType='Any'});security=@([pscustomobject]@{Authentication='NotRequired';Encryption='NotRequired';OverrideBlockRules=$false;LocalUser='Any';RemoteUser='Any';RemoteMachine='Any'})}
 $script:Rules+=@([pscustomobject]@{rule=$rule;filters=$filters});$rule
}
function Remove-NetFirewallRule {param($Name,$PolicyStore,$ErrorAction) if($PolicyStore -cne 'PersistentStore' -or $Name -cnotmatch '^WB08-VM-20261113-A1-0[1-7]$'){throw 'OUTSIDE_VM_RULE_GROUP'};$script:Removes+=@($Name);$script:Rules=@($script:Rules|Where-Object{$_.rule.Name -cne $Name})}
function Get-NetFirewallRule {throw 'REAL_FIREWALL_READ_FORBIDDEN'}
function Get-NetFirewallProfile {throw 'REAL_FIREWALL_READ_FORBIDDEN'}
function Set-NetFirewallProfile {throw 'GLOBAL_PROFILE_CHANGE_FORBIDDEN'}
function Set-NetFirewallRule {throw 'EXISTING_RULE_CHANGE_FORBIDDEN'}
${scenario === 'program-drift' ? `[IO.File]::AppendAllText(${quote(join(app, plan.programs[0].relativePath))},'drift')` : ''}
$first=Invoke-WB08TargetAppNetwork -Action $(if('${scenario}' -ceq 'inspect'){$Action}else{'Apply'})
$second=$null
if('${scenario}' -ceq 'round-trip' -or '${scenario}' -ceq 'external-change'){
 if('${scenario}' -ceq 'external-change'){$script:Rules[6].filters.security[0].RemoteMachine='external-change'}
 $second=Invoke-WB08TargetAppNetwork -Action Restore
}
[IO.File]::WriteAllText(${quote(output)},([ordered]@{first=$first;second=$second;creates=@($script:Creates);removes=@($script:Removes);remaining=@($script:Rules);unrelated=$script:Unrelated}|ConvertTo-Json -Depth 35))
`;
  return { script, output };
}

function collectionFixture(f) {
  const bundle = join(f.folder, 'supplement'), candidate = join(f.folder, 'candidate');
  const workspaces = join(f.folder, 'workspaces'), positive = join(f.folder, 'outputs/正例'), negative = join(f.folder, 'outputs/负例');
  for (const path of [bundle, candidate, workspaces, positive]) mkdirSync(path, { recursive: true });
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', root = join(workspaces, id), config = join(root, '00_任务配置');
  mkdirSync(join(config, 'versions'), { recursive: true });
  const manifest = { schemaVersion: 2, dataVersion: 2, layoutVersion: 2, workspaceId: id, revision: 1,
    caseLabel: 'WB08-VM-20261113-正例', appVersion: '0.1.0', createdAt: '2026-11-13T01:02:03.000Z', updatedAt: '2026-11-13T01:02:03.000Z',
    publishRoot: join(positive, '02_Agent脱敏材料'), storage: { protocol: 'wb05-activation-v2',
      case: { rootIdentity: '12345678:1234567812345678', epochId: '11111111-1111-4111-8111-111111111111', formatSha256: '1'.repeat(64), appendLedgerIdentity: '12345678:1234567812345679' },
      publication: { rootIdentity: '12345678:1234567812345680', epochId: '22222222-2222-4222-8222-222222222222', formatSha256: '2'.repeat(64), parentIdentity: '12345678:1234567812345681' } } };
  const save = () => { const raw = Buffer.from(JSON.stringify(manifest) + '\n'); writeFileSync(join(config, 'versions/00000001.json'), raw);
    writeFileSync(join(config, 'current.json'), JSON.stringify({ schemaVersion: 1, workspaceId: id, revision: 1, manifestSha256: sha(raw) })); };
  save(); writeFileSync(join(root, 'synthetic.txt'), 'VM SYNTHETIC ONLY\n');
  for (const path of [join(bundle, '工具/应用禁网/state'), join(bundle, '工具/应用禁网/results'), join(candidate, '工具/授权负例/reports')]) {
    mkdirSync(path, { recursive: true }); writeFileSync(join(path, 'synthetic.json'), '{}\n');
  }
  return { bundle, candidate, workspaces, positive, negative, root, config, manifest, save,
    context: { Bundle: bundle, CandidateBundle: candidate, Workspaces: workspaces, Positive: positive, Negative: negative } };
}

test('VM supplement builder exists without altering the original T kit', () => {
  assert.ok(existsSync(fileURLToPath(builder)), 'VM_ACCEPTANCE_BUILDER_MISSING');
});

test('VM supplement binds one candidate and new scope, preserves seven program pins and old T inputs', async t => fixture(t, ({ api, summary, net, collector }) => {
  assert.equal(api.VM_SCOPE.task, task);
  assert.equal(api.VM_SCOPE.candidateZipSha256, 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a');
  const original = JSON.parse(readFileSync(join(repo, oldInputs[4])));
  const plan = JSON.parse(readFileSync(join(net, 'seven-programs.json')));
  assert.deepEqual(plan.programs, original.programs);
  assert.equal(plan.targetMachine, machine); assert.equal(plan.groupPrefix, group); assert.equal(plan.task, task);
  assert.equal(plan.softwareRoot, 'C:\\WB08独立验收-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版');
  const manifest = JSON.parse(readFileSync(join(summary.filesDirectory, 'manifest.json')));
  assert.equal(manifest.candidateZipSha256, api.VM_SCOPE.candidateZipSha256);
  assert.equal(manifest.selfDigestExcluded, 'manifest.json');
  for (const row of manifest.members) {
    const raw = readFileSync(join(summary.filesDirectory, row.path));
    assert.equal(raw.length, row.bytes); assert.equal(sha(raw), row.sha256);
  }
  assert.equal(summary.productExecuted, false); assert.equal(summary.firewallModified, false);
  assert.ok(Object.values(summary.gates).every(value => value === false));
  const script = readFileSync(join(net, 'set-target-app-network.ps1'), 'utf8');
  assert.match(script, /\$Action = 'Inspect'/); assert.match(script, /FIXED_TARGET_MACHINE_REQUIRED/);
  const core = readFileSync(join(collector, 'collect-final-results.ps1'), 'utf8');
  for (const text of ['WORKSPACE_WRITE_LOCK_PRESENT', 'SOURCE_INVENTORY_DRIFT', 'PHYSICAL_SOURCE_OUTPUT_OVERLAP', '536870912', '2147483648', '10000']) assert.ok(core.includes(text), text);
  assert.ok(core.includes('WB08-VM-20261113-正例')); assert.ok(core.includes('WB08-VM-20261113-负例'));
  assert.ok(!core.includes('WB08-FINAL-20261112-原T'));
}));

test('builder refuses identity overrides, existing output, and drifted reviewed cores', async t => fixture(t, async ({ api, folder }) => {
  await assert.rejects(api.buildVmAcceptanceKit({ outputDirectory: join(folder, 'other'), targetMachine: 'OTHER' }), /BUILD_OPTION_NOT_ALLOWED/);
  await assert.rejects(api.buildVmAcceptanceKit({ outputDirectory: join(folder, 'kit') }), /NEW_OUTPUT_DIRECTORY_REQUIRED/);
  assert.throws(() => api.deriveVmCollectorCore(Buffer.from('changed')), /REVIEWED_COLLECTOR_CORE_SHA256/);
  assert.throws(() => api.deriveVmNetworkCore(Buffer.from('changed'), Buffer.from('{}')), /REVIEWED_NETWORK_CORE_SHA256/);
}));

test('default supplement output is a new child of the existing VM evidence root', async t => fixture(t, async ({ api, folder }) => {
  assert.equal(api.DEFAULT_OUTPUT_DIRECTORY, join(repo, 'artifacts/WB-08/vm-acceptance-20261113/supplement-kit'));
  const existing = join(folder, 'environment-evidence.json'); writeFileSync(existing, 'EXISTING ENVIRONMENT EVIDENCE\n');
  const digest = sha(readFileSync(existing));
  await api.buildVmAcceptanceKit({ outputDirectory: join(folder, 'new-supplement-child') });
  assert.equal(sha(readFileSync(existing)), digest);
}));

for (const engine of ['powershell.exe', 'pwsh.exe']) {
  test(engine + ': generated scripts parse, plan tampering fails, and ZIP independently matches all pinned entries', async t => fixture(t, ({ folder, summary, net, collector }) => {
    const output = join(folder, 'archive-check.json');
    runPs(engine, folder, `
foreach($script in @(${quote(join(net, 'set-target-app-network.ps1'))},${quote(join(collector, 'collect-final-results.ps1'))})){
 $tokens=$null;$errors=$null;[void][Management.Automation.Language.Parser]::ParseFile($script,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw ($errors|Out-String)}
}
. ${quote(join(net, 'set-target-app-network.ps1'))}
$trusted=Get-WB08NetworkSetupPlan
if($Action -cne 'Inspect' -or $trusted.plan.targetMachine -cne '${machine}'){throw 'VM_SCOPE_NOT_FIXED'}
$path=${quote(join(net, 'seven-programs.json'))};$raw=[IO.File]::ReadAllBytes($path)
try{[IO.File]::AppendAllText($path,' ');try{Get-WB08NetworkSetupPlan|Out-Null;throw 'TAMPER_ACCEPTED'}catch{if($_.Exception.Message -cne 'TRUSTED_SEVEN_PROGRAM_PLAN_DIGEST_MISMATCH'){throw}}}finally{[IO.File]::WriteAllBytes($path,$raw)}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead(${quote(summary.zip)})
try{$rows=@(foreach($entry in $zip.Entries){$s=$entry.Open();$hash=[Security.Cryptography.SHA256]::Create();try{[pscustomobject]@{name=$entry.FullName;bytes=$entry.Length;sha256=([BitConverter]::ToString($hash.ComputeHash($s))).Replace('-','').ToLowerInvariant()}}finally{$hash.Dispose();$s.Dispose()}})}finally{$zip.Dispose()}
[IO.File]::WriteAllText(${quote(output)},(ConvertTo-Json -InputObject $rows -Depth 6))
`);
    const rows = JSON.parse(readFileSync(output));
    const manifest = JSON.parse(readFileSync(join(summary.filesDirectory, 'manifest.json')));
    assert.equal(rows.length, manifest.members.length + 1);
    for (const row of rows) {
      const relative = row.name.slice((summary.archiveRoot + '/').length);
      assert.equal(row.sha256, sha(readFileSync(join(summary.filesDirectory, relative))));
    }
  }));

  for (const scenario of ['valid', 'wrong-machine', 'wrong-user', 'wrong-profile', 'elevated']) {
    test(engine + ': collector actual identity guard ' + scenario, async t => fixture(t, ({ folder, collector, api }) => {
      const observation = { machine, user: '小李', profile: 'C:\\Users\\小李', isAdministrator: false };
      if (scenario === 'wrong-machine') observation.machine = 'OTHER';
      if (scenario === 'wrong-user') observation.user = 'OTHER';
      if (scenario === 'wrong-profile') observation.profile = 'C:\\Users\\OTHER';
      if (scenario === 'elevated') observation.isAdministrator = true;
      const expected = { 'wrong-machine': 'VM_TARGET_MACHINE_REQUIRED', 'wrong-user': 'VM_USER_REQUIRED', 'wrong-profile': 'VM_PROFILE_REQUIRED', elevated: 'DO_NOT_RUN_ELEVATED' }[scenario];
      runPs(engine, folder, `
. ${quote(join(collector, 'collect-final-results.ps1'))}
function Get-WB08VMCollectorIdentity {ConvertFrom-Json ${quote(JSON.stringify(observation))}}
try{$ctx=Get-WB08FinalContext;if('${scenario}' -cne 'valid'){throw 'INVALID_IDENTITY_ACCEPTED'};if($ctx.Bundle -cne ${quote(api.VM_SCOPE.supplementRoot)}){throw 'CONTEXT_ROOT'}}catch{if('${scenario}' -ceq 'valid' -or $_.Exception.Message -cne '${expected ?? ''}'){throw}}
`);
    }));
  }

  for (const scenario of ['round-trip', 'external-change', 'inspect', 'wrong-machine', 'non-admin', 'program-drift']) {
    test(engine + ': isolated firewall mock ' + scenario, async t => fixture(t, f => {
      const { script, output } = firewallMock(f, scenario); runPs(engine, f.folder, script);
      const actual = JSON.parse(readFileSync(output));
      const rejected = ['wrong-machine', 'non-admin', 'program-drift'].includes(scenario);
      assert.equal(actual.first === 0, !rejected);
      assert.deepEqual(actual.unrelated.map(row => row.Name), ['UU-KEEP', 'WB08-FINAL-20261112-A1-01']);
      const names = Array.from({ length: 7 }, (_, i) => group + '-0' + (i + 1));
      assert.deepEqual(actual.creates, rejected || scenario === 'inspect' ? [] : names);
      assert.deepEqual(actual.removes, scenario === 'round-trip' ? names : []);
      if (scenario === 'round-trip') assert.equal(actual.second, 0);
      if (scenario === 'external-change') { assert.notEqual(actual.second, 0); assert.equal(actual.remaining.length, 7); }
      const reports = readdirSync(join(f.net, 'results')).map(path => JSON.parse(readFileSync(join(f.net, 'results', path, 'report.json'))));
      for (const report of reports) {
        assert.equal(report.productExecuted, false); assert.equal(report.globalProfilesChanged, false);
        assert.equal(report.actualConnectivityTested, false); assert.ok(Object.values(report.gates).every(value => value === false));
      }
    }));
  }

  for (const scenario of ['collect', 'unknown-case', 'wrong-publish-root', 'lock', 'collision', 'source-drift', 'alias-overlap']) {
    test(engine + ': synthetic VM collection ' + scenario, async t => fixture(t, f => {
      const c = collectionFixture(f), runId = 'run-20261113T010203Z-11111111-1111-4111-8111-111111111111';
      if (scenario === 'unknown-case') { c.manifest.caseLabel = 'OTHER'; c.save(); }
      if (scenario === 'wrong-publish-root') { c.manifest.publishRoot = join(c.negative, '02_Agent脱敏材料'); c.save(); }
      if (scenario === 'lock') writeFileSync(join(c.config, '.write-lock'), '{}');
      if (scenario === 'collision') mkdirSync(join(c.bundle, '回传结果', runId), { recursive: true });
      if (scenario === 'alias-overlap') c.context.Positive = c.workspaces;
      const output = join(f.folder, 'collection-observation.json');
      let injection = '';
      if (scenario === 'source-drift') injection = `
$script:drifted=$false
Set-Item Function:Get-WB08InventoryOriginal (Get-Item Function:Get-WB08Inventory).ScriptBlock
function Get-WB08Inventory {param($Source) $inventory=@(Get-WB08InventoryOriginal $Source);if(-not $script:drifted){[IO.File]::WriteAllText(${quote(join(c.root, 'race.txt'))},'synthetic race');$script:drifted=$true};return $inventory}
`;
      const diagnostic = runPs(engine, f.folder, `
. ${quote(join(f.collector, 'collect-final-results.ps1'))}
$ctx=@{${Object.entries(c.context).map(([key, value]) => key + '=' + quote(value)).join(';')}}
${injection}
$result=Invoke-WB08FinalCollection -Context $ctx -RunId '${runId}'
if($result.status -ceq 'COLLECTED'){
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zip=[IO.Compression.ZipFile]::OpenRead($result.zip.path)
 try{foreach($row in $result.files){$entry=$zip.GetEntry($row.archivePath);$s=$entry.Open();try{if($entry.Length -ne $row.bytes -or (Get-WB08Digest $s) -cne $row.sha256){throw 'COLLECTION_ZIP_BYTES'}}finally{$s.Dispose()}}}finally{$zip.Dispose()}
}
[IO.File]::WriteAllText(${quote(output)},($result|ConvertTo-Json -Depth 30))
`);
      const actual = JSON.parse(readFileSync(output));
      if (scenario === 'collect') {
        assert.equal(actual.status, 'COLLECTED', diagnostic + JSON.stringify(actual));
        assert.ok(actual.files.some(row => row.sourceId === 'access:reports'));
        assert.ok(actual.files.some(row => row.sourceId === 'network:state'));
        assert.ok(actual.files.filter(row => row.sourceId.startsWith('workspace:')).every(row => row.caseCode === 'WB08-VM-20261113-正例'));
      } else {
        assert.equal(actual.status, 'REJECTED');
        const expected = { 'unknown-case': 'UNAPPROVED_CASE_PRESENT_ARCHIVE_OLD_WORKSPACES_FIRST',
          'wrong-publish-root': 'FIXED_PUBLICATION_ROOT_REQUIRED', lock: 'WORKSPACE_WRITE_LOCK_PRESENT',
          collision: 'RUN_OUTPUT_COLLISION', 'source-drift': 'SOURCE_INVENTORY_DRIFT', 'alias-overlap': 'PHYSICAL_SOURCE_OUTPUT_OVERLAP' };
        assert.equal(actual.errorCode, expected[scenario]);
      }
      assert.equal(readFileSync(join(c.root, 'synthetic.txt'), 'utf8'), 'VM SYNTHETIC ONLY\n');
      assert.equal(actual.productExecuted, false); assert.equal(actual.sourceModified, false);
      assert.equal(actual.functionalAcceptance, false); assert.equal(actual.formalAcceptance, false);
    }));
  }
}
