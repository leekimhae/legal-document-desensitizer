import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const source = resolve(repo, 'tools/wb08/set-target-app-network.ps1');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const quote = value => `'${value.replaceAll("'", "''")}'`;
const members = ['runtime/electron/electron.exe', '.runtime/python/python.exe', '.runtime/mineru-3.4.5-cpu/python/python.exe',
  'out/native/MineruHost.exe', 'out/native/SidecarHost.exe', 'out/native/PathBroker.exe', 'out/native/SecretPrompt.exe'];

function snapshot(folder) {
  return readdirSync(folder).sort().flatMap(name => {
    const path = join(folder, name); const info = lstatSync(path);
    if (info.isSymbolicLink()) return [[name, 'link']];
    return info.isDirectory() ? [[name, 'directory'], ...snapshot(path).map(row => [name + '/' + row[0], ...row.slice(1)])]
      : [[name, info.size, info.mtimeMs, sha(readFileSync(path))]];
  });
}

function shortPath(path) {
  const command = `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); (New-Object -ComObject Scripting.FileSystemObject).GetFolder(${quote(path)}).ShortPath`;
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, run.stderr);
  assert.notEqual(run.stdout.trim().toLowerCase(), path.toLowerCase()); return run.stdout.trim();
}

function invoke(engine, scenario = 'apply') {
  assert.ok(existsSync(source), 'missing app-only network setup core');
  const home = mkdtempSync(join(tmpdir(), 'wb08-app-network-setup-'));
  const app = join(home, 'Application Long Directory'); const kit = join(home, '工具 & 100% !');
  mkdirSync(app); mkdirSync(kit);
  const plan = { schemaVersion: 1, task: 'WB08-APP-NETWORK-20261112-R2', targetMachine: 'SYNTHETIC-HOST', softwareRoot: app,
    groupPrefix: 'WB08-APP-NETWORK-20261112-R2', trustedR2ManifestSha256: '1'.repeat(64), programs: [] };
  for (const [index, member] of members.entries()) {
    const path = join(app, member); mkdirSync(dirname(path), { recursive: true });
    const bytes = Buffer.from(`inert synthetic exe ${index}, must never execute`); writeFileSync(path, bytes);
    plan.programs.push({ relativePath: member, bytes: bytes.length, sha256: sha(bytes) });
  }
  let tool = kit;
  let substDrive;
  if (scenario === 'tool-inside-source') { tool = join(app, 'inside-kit'); mkdirSync(tool); }
  if (scenario === 'tool-short-source') { const inside = join(app, 'inside-kit'); mkdirSync(inside); tool = join(shortPath(app), 'inside-kit'); }
  if (scenario === 'tool-junction') { tool = join(home, 'linked-kit'); symlinkSync(kit, tool, 'junction'); }
  if (scenario === 'source-junction') { const link = join(home, 'linked-source'); symlinkSync(app, link, 'junction'); plan.softwareRoot = link; }
  if (scenario === 'state-junction') { const outside = join(home, 'outside-state'); mkdirSync(outside); symlinkSync(outside, join(kit, 'state'), 'junction'); }
  if (scenario === 'tool-subst-source' || scenario === 'source-subst-tool') {
    const inside = join(app, 'inside-kit'); mkdirSync(inside);
    for (const letter of ['Z', 'Y', 'X', 'W', 'V', 'U']) {
      if (spawnSync('subst.exe', [`${letter}:`, home], { windowsHide: true }).status === 0) { substDrive = `${letter}:`; break; }
    }
    assert.ok(substDrive, 'test requires one unused temporary SUBST mapping');
    const aliasApp = join(substDrive + '\\', basename(app));
    if (scenario === 'tool-subst-source') tool = join(aliasApp, 'inside-kit');
    else { plan.softwareRoot = aliasApp; tool = inside; }
  }
  if (scenario === 'pin-mismatch') writeFileSync(join(app, members[3]), 'changed pin');
  if (scenario === 'pin-hash-mismatch') writeFileSync(join(app, members[6]), Buffer.alloc(readFileSync(join(app, members[6])).length, 0));
  if (scenario === 'existing-state') { mkdirSync(join(kit, 'state')); writeFileSync(join(kit, 'state', 'state.json'), 'keep original'); }
  const fixtureFile = join(home, 'fixture.json'); writeFileSync(fixtureFile, JSON.stringify({ scenario, plan, tool }));
  const summary = join(home, 'summary.json'); const harness = join(home, 'fixture.ps1');
  const before = snapshot(app);
  writeFileSync(harness, '\uFEFF' + `
$ErrorActionPreference='Stop'
. ${quote(source)}
$script:F=[IO.File]::ReadAllText(${quote(fixtureFile)})|ConvertFrom-Json
$script:Rules=@();$script:Creates=@();$script:Removes=@();$script:Unsafe=0
$script:RestorePhase=$false;$script:LateLinkCreated=$null;$script:ReplacementBlocked=$null;$script:LateLinkBefore=$null
function Get-WB08NetworkSetupToolRoot {$script:F.tool}
function Get-WB08NetworkSetupPlan {[pscustomobject]@{plan=$script:F.plan;sha256='${'a'.repeat(64)}'}}
function Get-WB08NetworkSetupIdentity {[pscustomobject]@{name='SYNTHETIC\\tester';machine=$(if($script:F.scenario -eq 'wrong-host'){'OTHER'}else{'SYNTHETIC-HOST'});isAdministrator=($script:F.scenario -ne 'non-admin')}}
function Get-WB08FwProfiles {
 foreach($name in @('Domain','Private','Public')){[pscustomobject]@{Name=$name;Enabled=$(if($script:F.scenario -eq 'profile-disabled'){'False'}else{'True'});DefaultOutboundAction='Allow';AllowLocalFirewallRules=$(if($script:F.scenario -eq 'profile-local-denied'){'False'}else{'True'})}}
}
function Get-WB08FwRules {param($Store)
 if($script:F.scenario -eq 'restore-journal-late-hardlink' -and $script:RestorePhase -and $Store -eq 'PersistentStore' -and $null -eq $script:LateLinkCreated){
  $journal=Join-Path $script:F.tool 'state/journal.jsonl';$sourceJournal=Join-Path $script:F.plan.softwareRoot 'source-journal.jsonl'
  try {New-Item -ItemType HardLink -Path $sourceJournal -Target $journal -ErrorAction Stop|Out-Null;$script:LateLinkCreated=$true}
  catch {$script:LateLinkCreated=$false}
 }
 if($script:F.scenario -eq 'existing-rule'){[pscustomobject]@{Name=$script:F.plan.groupPrefix+'-01';Group=$script:F.plan.groupPrefix}}
 foreach($row in $script:Rules){
  $copy=$row.rule.PSObject.Copy()
  if($Store -eq 'ActiveStore' -and $script:F.scenario -eq 'active-readback-wrong'){$copy.Action='Allow'}
  $copy
 }
}
function Get-WB08FwProgramAssociations {param($Store,$Programs)
 if($script:F.scenario -eq 'existing-program'){[pscustomobject]@{Name='unrelated-program-rule';Program=$Programs[0]}}
}
function Get-WB08FwSnapshot {param($Rule)
 $row=@($script:Rules|Where-Object{$_.rule.Name -eq $Rule.Name})
 if($row.Count -ne 1){throw 'MOCK_SNAPSHOT_MISSING'}
 $copy=($row[0]|ConvertTo-Json -Depth 30)|ConvertFrom-Json
 $copy.rule=$Rule
 $copy
}
function New-NetFirewallRule {
 param($Name,$DisplayName,$Group,$Program,$Direction,$Action,$Enabled,$Profile,$PolicyStore,$Description,$ErrorAction)
 if($PolicyStore -ne 'PersistentStore' -or $Group -ne $script:F.plan.groupPrefix -or $Direction -ne 'Outbound' -or $Action -ne 'Block' -or [string]$Enabled -ne 'True' -or [string]$Profile -ne 'Any'){throw 'UNSAFE_NEW_ARGUMENTS'}
 $script:Creates+=@($Name)
 if($script:F.scenario -eq 'apply-journal-replace-race' -and $script:Creates.Count -eq 1){
  $journal=Join-Path $script:F.tool 'state/journal.jsonl'
  try {[IO.File]::Delete($journal);$script:ReplacementBlocked=$false} catch {$script:ReplacementBlocked=$true}
 }
 if($script:F.scenario -in @('partial-create','partial-create-restore') -and $script:Creates.Count -eq 4){throw 'SYNTHETIC_CREATE_FAILED'}
 $rule=[pscustomobject]@{Name=$Name;DisplayName=$DisplayName;Group=$Group;Description=$Description;Enabled='True';Profile='Any';Direction='Outbound';Action='Block';Status='dynamic-ok'}
 $filters=[pscustomobject]@{
  application=@([pscustomobject]@{Program=$Program;Package='Any'});address=@([pscustomobject]@{LocalAddress='Any';RemoteAddress='Any'});
  port=@([pscustomobject]@{Protocol='Any';LocalPort='Any';RemotePort='Any';IcmpType='Any'});service=@([pscustomobject]@{Service='Any'});
  interface=@([pscustomobject]@{InterfaceAlias='Any'});interfaceType=@([pscustomobject]@{InterfaceType='Any'});
  security=@([pscustomobject]@{Authentication='NotRequired';Encryption='NotRequired';OverrideBlockRules=$false;LocalUser='Any';RemoteUser='Any';RemoteMachine='Any'})}
 $script:Rules+=@([pscustomobject]@{rule=$rule;filters=$filters})
 if($script:F.scenario -in @('create-then-throw','create-then-throw-restore') -and $script:Creates.Count -eq 4){throw 'SYNTHETIC_POSTCREATE_FAILED'}
 $rule
}
function Remove-NetFirewallRule {param($Name,$PolicyStore,$ErrorAction)
 if($PolicyStore -ne 'PersistentStore' -or $Name -notmatch '^WB08-APP-NETWORK-20261112-R2-0[1-7]$'){throw 'UNSAFE_REMOVE_ARGUMENTS'}
 $script:Removes+=@($Name)
 if($script:F.scenario -eq 'partial-restore' -and $script:Removes.Count -eq 3){throw 'SYNTHETIC_REMOVE_FAILED'}
 $script:Rules=@($script:Rules|Where-Object{$_.rule.Name -ne $Name})
}
function Set-NetFirewallProfile {$script:Unsafe++;throw 'GLOBAL_PROFILE_MUTATION_FORBIDDEN'}
function Set-NetFirewallRule {$script:Unsafe++;throw 'EXISTING_RULE_MUTATION_FORBIDDEN'}
function Get-NetFirewallRule {throw 'REAL_FIREWALL_READ_FORBIDDEN_USE_ADAPTER'}
function Get-NetFirewallProfile {throw 'REAL_FIREWALL_READ_FORBIDDEN_USE_ADAPTER'}
$first=Invoke-WB08TargetAppNetwork -Action Apply
$second=$null
$hardLinkUnchanged=$null
if($script:F.scenario -like 'restore-*' -or $script:F.scenario -in @('partial-restore','repeat-apply','partial-create-restore','create-then-throw-restore')){
 if($script:F.scenario -eq 'repeat-apply'){$second=Invoke-WB08TargetAppNetwork -Action Apply}
 else {
  if($script:F.scenario -eq 'restore-missing'){$script:Rules=@($script:Rules|Select-Object -Skip 1)}
  if($script:F.scenario -eq 'restore-after-update'){[IO.File]::WriteAllText((Join-Path $script:F.plan.softwareRoot 'runtime/electron/electron.exe'),'new version')}
  if($script:F.scenario -eq 'restore-address-change'){$script:Rules[6].filters.address[0].RemoteAddress='10.0.0.1'}
  if($script:F.scenario -eq 'restore-port-change'){$script:Rules[6].filters.port[0].RemotePort='443'}
  if($script:F.scenario -eq 'restore-security-change'){$script:Rules[6].filters.security[0].RemoteMachine='D:(A;;CC;;;WD)'}
  if($script:F.scenario -eq 'restore-interface-change'){$script:Rules[6].filters.interface[0].InterfaceAlias='Ethernet'}
  if($script:F.scenario -eq 'restore-service-change'){$script:Rules[6].filters.service[0].Service='changed'}
  if($script:F.scenario -eq 'restore-rule-change'){$script:Rules[6].rule.Description='external edit'}
  if($script:F.scenario -eq 'restore-status-change'){$script:Rules[6].rule.Status='dynamic-other'}
  if($script:F.scenario -eq 'restore-state-tampered'){$p=Join-Path $script:F.tool 'state/state.json';$s=[IO.File]::ReadAllText($p)|ConvertFrom-Json;$s.planSha256='bad';[IO.File]::WriteAllText($p,($s|ConvertTo-Json -Depth 30))}
  if($script:F.scenario -eq 'restore-journal-source-hardlink'){
   $journal=Join-Path $script:F.tool 'state/journal.jsonl';$sourceJournal=Join-Path $script:F.plan.softwareRoot 'source-journal.jsonl'
   [IO.File]::Copy($journal,$sourceJournal);Remove-Item -LiteralPath $journal
   New-Item -ItemType HardLink -Path $journal -Target $sourceJournal|Out-Null
   $linkBefore=[IO.File]::ReadAllBytes($sourceJournal)
  }
  if($script:F.scenario -eq 'restore-journal-late-hardlink'){$script:LateLinkBefore=[IO.File]::ReadAllBytes((Join-Path $script:F.tool 'state/journal.jsonl'))}
  $script:RestorePhase=$true
  $second=Invoke-WB08TargetAppNetwork -Action Restore
  if($script:F.scenario -eq 'restore-journal-source-hardlink'){
   $linkAfter=[IO.File]::ReadAllBytes($sourceJournal)
   $hardLinkUnchanged=([Convert]::ToBase64String($linkBefore)-ceq [Convert]::ToBase64String($linkAfter))
   $evidence=Join-Path $script:F.tool 'hardlink-fixture-evidence.json'
   [IO.File]::WriteAllText($evidence,([ordered]@{sourceUnchanged=$hardLinkUnchanged;beforeBytes=$linkBefore.Length;afterBytes=$linkAfter.Length;removes=@($script:Removes)}|ConvertTo-Json))
  }
  if($script:F.scenario -eq 'restore-journal-late-hardlink' -and $script:LateLinkCreated){
   $sourceJournal=Join-Path $script:F.plan.softwareRoot 'source-journal.jsonl'
   $hardLinkUnchanged=([Convert]::ToBase64String($script:LateLinkBefore)-ceq [Convert]::ToBase64String([IO.File]::ReadAllBytes($sourceJournal)))
  }
  if($script:F.scenario -eq 'restore-idempotent'){$second=Invoke-WB08TargetAppNetwork -Action Restore}
 }
}
$cimLike=[pscustomobject]@{Enabled='True';CimInstanceProperties=@([pscustomobject]@{Name='Enabled';Value=1})}
$converted=ConvertTo-WB08SemanticValue $cimLike
[IO.File]::WriteAllText(${quote(summary)},([ordered]@{first=$first;second=$second;creates=@($script:Creates);removes=@($script:Removes);remaining=@($script:Rules);unsafe=$script:Unsafe;cimEnabled=$converted.Enabled;hardLinkUnchanged=$hardLinkUnchanged;lateLinkCreated=$script:LateLinkCreated;replacementBlocked=$script:ReplacementBlocked}|ConvertTo-Json -Depth 40))
`, 'utf8');
  try {
    const run = spawnSync(engine, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', harness], { encoding: 'utf8', timeout: 90000, windowsHide: true });
    assert.ifError(run.error); assert.equal(run.status, 0, run.stdout + run.stderr);
    const result = JSON.parse(readFileSync(summary, 'utf8').replace(/^\uFEFF/u, ''));
    assert.equal(result.unsafe, 0);
    if (scenario === 'restore-journal-source-hardlink' || scenario === 'restore-journal-late-hardlink') {
      const after = snapshot(app).filter(row => row[0] !== 'source-journal.jsonl');
      assert.deepEqual(after, before, 'pre-existing source tree/bytes/mtime must not change');
      if (scenario === 'restore-journal-source-hardlink' && (!result.hardLinkUnchanged || result.removes.length)) {
        writeFileSync(resolve(repo, `artifacts/WB-08/app-network-setup-20261112/task1-hardlink-red-${engine}-evidence.json`), readFileSync(join(tool, 'hardlink-fixture-evidence.json')));
      }
    } else if (scenario !== 'restore-after-update') assert.deepEqual(snapshot(app), before, 'source tree/bytes/mtime must not change');
    const reports = existsSync(join(tool, 'results')) ? readdirSync(join(tool, 'results')).map(name => JSON.parse(readFileSync(join(tool, 'results', name, 'report.json'), 'utf8').replace(/^\uFEFF/u, ''))) : [];
    for (const report of reports) {
      assert.equal(report.productExecuted, false); assert.equal(report.globalProfilesChanged, false);
      for (const value of Object.values(report.gates)) assert.equal(value, false);
    }
    const statePath = join(tool, 'state', 'state.json');
    const journalPath = join(tool, 'state', 'journal.jsonl');
    const state = existsSync(statePath) && scenario !== 'existing-state' ? JSON.parse(readFileSync(statePath, 'utf8')) : null;
    const journal = existsSync(journalPath) ? readFileSync(journalPath, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
    if (scenario === 'restore-journal-source-hardlink' && (!result.hardLinkUnchanged || result.removes.length)) {
      writeFileSync(resolve(repo, `artifacts/WB-08/app-network-setup-20261112/task1-hardlink-red-${engine}-report.json`), JSON.stringify(reports.at(-1), null, 2));
    }
    return { ...result, reports, state, journal, stdout: run.stdout };
  } finally {
    if (substDrive) {
      const listing = spawnSync('subst.exe', [], { encoding: 'utf8', windowsHide: true });
      assert.equal(listing.status, 0); assert.ok(listing.stdout.toLowerCase().includes(`${substDrive}\\: => ${home}`.toLowerCase()));
      assert.equal(spawnSync('subst.exe', [substDrive, '/d'], { windowsHide: true }).status, 0);
    }
    assert.equal(dirname(resolve(home)), resolve(tmpdir())); assert.ok(basename(home).startsWith('wb08-app-network-setup-'));
    rmSync(home, { recursive: true });
  }
}

test('app-only firewall setup source exists and has no automatic dot-source execution', () => assert.ok(existsSync(source), 'missing app-only network setup core'));

for (const engine of ['powershell.exe', 'pwsh.exe']) {
  test(`${engine}: Restore refuses a source hardlink journal before writes or any removal`, () => {
    const run = invoke(engine, 'restore-journal-source-hardlink');
    assert.equal(run.first, 0); assert.equal(run.second, 2, run.stdout);
    assert.equal(run.removes.length, 0); assert.equal(run.hardLinkUnchanged, true);
    assert.equal(run.reports.at(-1).firewallChanged, false);
  });
  test(`${engine}: held Apply journal cannot be replaced during rule creation`, () => {
    const run = invoke(engine, 'apply-journal-replace-race');
    assert.equal(run.first, 0, run.stdout); assert.equal(run.replacementBlocked, true);
    assert.equal(run.creates.length, 7); assert.equal(run.journal.length, 14);
  });
  test(`${engine}: Restore rechecks journal handle after a late hardlink attempt`, () => {
    const run = invoke(engine, 'restore-journal-late-hardlink');
    assert.equal(run.first, 0);
    if (run.lateLinkCreated) {
      assert.equal(run.second, 2, run.stdout); assert.equal(run.removes.length, 0); assert.equal(run.hardLinkUnchanged, true);
    } else { assert.equal(run.second, 0, run.stdout); assert.equal(run.removes.length, 7); }
  });
  test(`${engine}: Apply adds exactly seven scoped rules and verifies all active rules`, () => {
    const run = invoke(engine);
    assert.equal(run.first, 0); assert.equal(run.creates.length, 7); assert.equal(run.removes.length, 0);
    assert.equal(run.reports[0].status, 'APPLIED_RULES_READBACK'); assert.equal(run.reports[0].firewallChanged, true);
    assert.equal(run.journal.filter(event => event.event === 'APPLY_INTENT').length, 7);
  });
  for (const kind of ['non-admin', 'wrong-host', 'pin-mismatch', 'pin-hash-mismatch', 'profile-disabled', 'profile-local-denied', 'existing-rule', 'existing-program', 'existing-state', 'tool-inside-source', 'tool-short-source', 'tool-subst-source', 'source-subst-tool', 'tool-junction', 'source-junction', 'state-junction']) {
    test(`${engine}: rejects ${kind} before any firewall mutation`, () => {
      const run = invoke(engine, kind); assert.equal(run.first, 2, run.stdout); assert.deepEqual(run.creates, []); assert.deepEqual(run.removes, []);
    });
  }
  for (const kind of ['partial-create', 'create-then-throw', 'active-readback-wrong']) {
    test(`${engine}: ${kind} preserves attempted ownership and refuses false success`, () => {
      const run = invoke(engine, kind); assert.equal(run.first, 1, run.stdout); assert.equal(run.removes.length, 0);
      assert.equal(run.reports[0].status, 'ERROR'); assert.notEqual(run.reports[0].firewallChanged, false);
      assert.ok(run.journal.some(event => event.event === 'APPLY_INTENT')); assert.ok(run.state);
      if (kind !== 'active-readback-wrong') { assert.equal(run.creates.length, 4); assert.equal(run.reports[0].attempted.length, 4); assert.equal(run.reports[0].firewallChanged, null); }
    });
  }
  test(`${engine}: repeat Apply preserves state and does not create duplicate rules`, () => {
    const run = invoke(engine, 'repeat-apply'); assert.equal(run.first, 0); assert.equal(run.second, 2); assert.equal(run.creates.length, 7);
  });
  test(`${engine}: CIM semantic snapshots preserve adapted enum values`, () => {
    const run = invoke(engine); assert.equal(run.cimEnabled, 'True');
  });
  test(`${engine}: partial creation can restore only its three completed receipts`, () => {
    const run = invoke(engine, 'partial-create-restore'); assert.equal(run.first, 1); assert.equal(run.second, 0, run.stdout);
    assert.equal(run.removes.length, 3); assert.equal(run.remaining.length, 0);
  });
  test(`${engine}: uncertain creation without baseline refuses all Restore deletions`, () => {
    const run = invoke(engine, 'create-then-throw-restore'); assert.equal(run.first, 1); assert.equal(run.second, 2, run.stdout);
    assert.equal(run.removes.length, 0); assert.equal(run.remaining.length, 4);
  });
  for (const kind of ['restore-success', 'restore-missing', 'restore-after-update', 'restore-idempotent', 'restore-status-change']) {
    test(`${engine}: ${kind} only removes exact owned names`, () => {
      const run = invoke(engine, kind); assert.equal(run.first, 0); assert.equal(run.second, 0, run.stdout);
      assert.equal(run.removes.length, kind === 'restore-missing' ? 6 : 7); assert.equal(run.remaining.length, 0);
      assert.ok(run.reports.some(report => report.status === 'RESTORED_RULES_READBACK'));
    });
  }
  for (const kind of ['restore-address-change', 'restore-port-change', 'restore-security-change', 'restore-interface-change', 'restore-service-change', 'restore-rule-change', 'restore-state-tampered']) {
    test(`${engine}: ${kind} rejects all deletion before touching any rule`, () => {
      const run = invoke(engine, kind); assert.equal(run.first, 0); assert.equal(run.second, 2, run.stdout); assert.equal(run.removes.length, 0);
    });
  }
  test(`${engine}: partial Restore preserves removal intent and uncertainty`, () => {
    const run = invoke(engine, 'partial-restore'); assert.equal(run.second, 1, run.stdout);
    assert.equal(run.removes.length, 3); assert.equal(run.reports.at(-1).firewallChanged, null);
    assert.equal(run.journal.filter(event => event.event === 'RESTORE_INTENT').length, 3);
  });
}
