import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repo = process.cwd();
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
function Get-WB08NetworkSetupToolRoot {$script:F.tool}
function Get-WB08NetworkSetupPlan {[pscustomobject]@{plan=$script:F.plan;sha256='${'a'.repeat(64)}'}}
function Get-WB08NetworkSetupIdentity {[pscustomobject]@{name='SYNTHETIC\\tester';machine=$(if($script:F.scenario -eq 'wrong-host'){'OTHER'}else{'SYNTHETIC-HOST'});isAdministrator=($script:F.scenario -ne 'non-admin')}}
function Get-WB08FwProfiles {
 foreach($name in @('Domain','Private','Public')){[pscustomobject]@{Name=$name;Enabled=$(if($script:F.scenario -eq 'profile-disabled'){'False'}else{'True'});DefaultOutboundAction='Allow';AllowLocalFirewallRules=$(if($script:F.scenario -eq 'profile-local-denied'){'False'}else{'True'})}}
}
function Get-WB08FwRules {param($Store)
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
  $originalJournal=Join-Path $script:F.tool 'state/journal.jsonl'
  $sourceJournal=Join-Path $script:F.plan.softwareRoot 'source-journal.jsonl'
  [IO.File]::Copy($originalJournal,$sourceJournal)
  Remove-Item -LiteralPath $originalJournal
  New-Item -ItemType HardLink -Path $originalJournal -Target $sourceJournal | Out-Null
  $linkHashBefore=(Get-WB08Digest ([IO.File]::ReadAllBytes($sourceJournal)))
  $linkBefore=[IO.File]::ReadAllText($sourceJournal).Length
  $second=Invoke-WB08TargetAppNetwork -Action Restore
  $linkHashAfter=(Get-WB08Digest ([IO.File]::ReadAllBytes($sourceJournal)))
  if($linkHashBefore -cne $linkHashAfter){throw 'SOURCE_HASH_CHANGED'}
  $linkAfter=[IO.File]::ReadAllText($sourceJournal).Length
  Write-Host ('HARDLINK_SOURCE_BYTES_BEFORE=' + $linkBefore + '; AFTER=' + $linkAfter)
  if($script:F.scenario -eq 'restore-idempotent'){$second=Invoke-WB08TargetAppNetwork -Action Restore}
 }
}
$cimLike=[pscustomobject]@{Enabled='True';CimInstanceProperties=@([pscustomobject]@{Name='Enabled';Value=1})}
$converted=ConvertTo-WB08SemanticValue $cimLike
[IO.File]::WriteAllText(${quote(summary)},([ordered]@{first=$first;second=$second;creates=@($script:Creates);removes=@($script:Removes);remaining=@($script:Rules);unsafe=$script:Unsafe;cimEnabled=$converted.Enabled}|ConvertTo-Json -Depth 40))
`, 'utf8');
  try {
    const run = spawnSync(engine, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', harness], { encoding: 'utf8', timeout: 90000, windowsHide: true });
    assert.ifError(run.error); assert.equal(run.status, 0, run.stdout + run.stderr);
    const result = JSON.parse(readFileSync(summary, 'utf8').replace(/^\uFEFF/u, ''));
    assert.equal(result.unsafe, 0);
    // fixture deliberately creates a source hardlink before Restore
    const reports = existsSync(join(tool, 'results')) ? readdirSync(join(tool, 'results')).map(name => JSON.parse(readFileSync(join(tool, 'results', name, 'report.json'), 'utf8').replace(/^\uFEFF/u, ''))) : [];
    for (const report of reports) {
      assert.equal(report.productExecuted, false); assert.equal(report.globalProfilesChanged, false);
      for (const value of Object.values(report.gates)) assert.equal(value, false);
    }
    const statePath = join(tool, 'state', 'state.json');
    const journalPath = join(tool, 'state', 'journal.jsonl');
    const state = existsSync(statePath) && scenario !== 'existing-state' ? JSON.parse(readFileSync(statePath, 'utf8')) : null;
    const journal = existsSync(journalPath) ? readFileSync(journalPath, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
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

for (const engine of ['powershell.exe','pwsh.exe']) {const result=invoke(engine,'restore-success'); assert.equal(result.first,0); assert.equal(result.second,2); assert.equal(result.removes.length,0); assert.match(result.stdout,/JOURNAL_HARD_LINKS_FORBIDDEN/); console.log(JSON.stringify({engine,first:result.first,restoreExit:result.second,removed:result.removes.length,sourceShaUnchanged:true,stdout:result.stdout}));}