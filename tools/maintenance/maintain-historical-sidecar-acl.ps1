param([switch]$Apply)
. "$PSScriptRoot/historical-sidecar-acl.ps1"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$inventory = Get-Content -LiteralPath (Join-Path $root 'artifacts/WB-04/resume-acl-owner-inventory.json') -Raw | ConvertFrom-Json
$profiles = @($inventory.profiles)
$sidSet = Assert-OldJobProfiles $profiles
Assert-NoNativeJobs
$mapping = 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings'
$formallyRecovered = @{}
$formal = Get-Content -LiteralPath (Join-Path $root 'artifacts/WB-04/resume-old-engine-host-recovery.json') -Raw | ConvertFrom-Json
if ($formal.code -ne 0 -or @($formal.remaining).Count -ne 0 -or @($formal.events | Where-Object { $_.event -eq 'recovered' -and $_.jobs -eq 1 }).Count -ne 1) { throw 'FORMAL_RECOVERY_NOT_VERIFIED' }
foreach ($p in $profiles) {
  if (-not (Test-Path -LiteralPath "$mapping\$($p.sid)")) {
    if ($p.moniker -cne 'caseredactor.job.f2d57044-ce73-4681-8130-9dfc4b16e002') { throw 'PROFILE_UNEXPECTEDLY_MISSING' }
    $formallyRecovered[$p.sid]=$true; continue
  }
  $live = Get-ItemProperty -LiteralPath "$mapping\$($p.sid)"
  if ($live.Moniker -cne $p.moniker) { throw 'PROFILE_IDENTITY_CHANGED' }
}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class OldJobMaintenance {
 [DllImport("userenv.dll", CharSet=CharSet.Unicode)] public static extern int DeleteAppContainerProfile(string name);
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern SafeFileHandle CreateFile(string p,uint a,uint s,IntPtr sa,uint c,uint f,IntPtr t);
 [StructLayout(LayoutKind.Sequential)] struct Info { public uint attr,createdLow,createdHigh,accessedLow,accessedHigh,writtenLow,writtenHigh,volume,sizeHigh,sizeLow,links,indexHigh,indexLow; }
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info info);
 public static string Identity(string p) { using(var h=CreateFile(p,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)) { Info i; if(h.IsInvalid || !GetFileInformationByHandle(h,out i)) throw new System.ComponentModel.Win32Exception(); return i.volume+":"+i.indexHigh+":"+i.indexLow; } }
}
'@
$targets = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
function Add-Target([string]$Path) {
  $full = Assert-PlainOwnedPath $Path $root
  while ($full.Length -ge $root.Length) {
    [void]$targets.Add($full)
    if ($full -eq $root) { break }
    $full = [IO.Path]::GetDirectoryName($full)
  }
}
foreach ($name in @('.runtime/python', '.runtime/markitdown-0.1.7', 'python-core')) {
  $queue = [Collections.Generic.Queue[string]]::new()
  $queue.Enqueue((Join-Path $root $name))
  while ($queue.Count) {
    $path = $queue.Dequeue(); Add-Target $path
    foreach ($child in Get-ChildItem -LiteralPath $path -Force) {
      Add-Target $child.FullName
      if ($child.PSIsContainer) { $queue.Enqueue($child.FullName) }
    }
    if ($targets.Count -gt 20000) { throw 'TARGET_LIMIT' }
  }
}
$integrity = Get-Content -LiteralPath (Join-Path $root 'out/native/SidecarIntegrity.cs') -Raw
foreach ($match in [regex]::Matches($integrity, '\{"([^"\r\n]+)","[0-9a-f]{64}"\}')) { Add-Target (Join-Path $root $match.Groups[1].Value) }
$records = @()
$scanned = 0
foreach ($path in ($targets | Sort-Object { $_.Length }, { $_ })) {
  $acl = Get-Acl -LiteralPath $path
  $before = $acl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::All)
  $filtered = Remove-ExplicitJobAces $before $sidSet
  $scanned++
  if (-not $filtered.removed) { continue }
  $item = Get-Item -LiteralPath $path -Force
  $records += [pscustomobject]@{ path=$path; identity=[OldJobMaintenance]::Identity($path); directory=$item.PSIsContainer;
    sha256=$(if (-not $item.PSIsContainer) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash });
    beforeSddl=$before; afterSddl=$filtered.sddl; removed=$filtered.removed }
}
$evidence = Join-Path $root 'artifacts/WB-04/native-history-maintenance'
[IO.Directory]::CreateDirectory($evidence) | Out-Null
$backupRoot = Join-Path $root '.runtime/wb04a-native-history-maintenance'
[IO.Directory]::CreateDirectory($backupRoot) | Out-Null
$backupPath = Join-Path $backupRoot 'acl-backup.json'
if ($Apply -and (Test-Path -LiteralPath $backupPath)) { throw 'BACKUP_ALREADY_EXISTS' }
$backup = @{ capturedAt=[DateTimeOffset]::Now.ToString('o'); applied=$false; scanned=$scanned; profiles=$profiles; formallyRecovered=@($formallyRecovered.Keys); records=$records }
$savedBackup = $(if ($Apply) { $backupPath } else { Join-Path $backupRoot 'dry-run.json' })
$backup | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $savedBackup -Encoding UTF8
@{ path=$savedBackup; sha256=(Get-FileHash -LiteralPath $savedBackup).Hash } | ConvertTo-Json -Compress |
  Add-Content -LiteralPath (Join-Path $evidence 'backup-index.jsonl') -Encoding UTF8
Write-Output "scanned=$scanned affected=$($records.Count) aces=$(($records | Measure-Object removed -Sum).Sum) profiles=$($profiles.Count) apply=$Apply"
if (-not $Apply) { exit 0 }
# Finish every identity/permission/content preflight before the first write.
Assert-NoNativeJobs
foreach ($r in $records) {
  [void](Assert-PlainOwnedPath $r.path $root)
  if ([OldJobMaintenance]::Identity($r.path) -ne $r.identity -or
      (Get-Acl -LiteralPath $r.path).Sddl -ne $r.beforeSddl) { throw 'TARGET_IDENTITY_OR_ACL_CHANGED' }
  if (-not $r.directory -and (Get-FileHash -LiteralPath $r.path).Hash -ne $r.sha256) { throw 'CONTENT_CHANGED' }
}
$journal = Join-Path $evidence 'applied.jsonl'
foreach ($r in $records) {
  Assert-NoNativeJobs
  [void](Assert-PlainOwnedPath $r.path $root)
  if ([OldJobMaintenance]::Identity($r.path) -ne $r.identity) { throw 'TARGET_IDENTITY_CHANGED' }
  $acl = Get-Acl -LiteralPath $r.path
  $acl.SetSecurityDescriptorSddlForm($r.afterSddl, [Security.AccessControl.AccessControlSections]::Access)
  Set-Acl -LiteralPath $r.path -AclObject $acl
  if ((Get-Acl -LiteralPath $r.path).Sddl -ne $r.afterSddl) { throw 'ACL_VERIFY_FAILED' }
  @{ path=$r.path; removed=$r.removed } | ConvertTo-Json -Compress | Add-Content -LiteralPath $journal -Encoding UTF8
}
foreach ($p in $profiles) {
  Assert-NoNativeJobs
  if ($formallyRecovered.ContainsKey($p.sid)) { continue }
  $live = Get-ItemProperty -LiteralPath "$mapping\$($p.sid)"
  if ($live.Moniker -cne $p.moniker) { throw 'PROFILE_IDENTITY_CHANGED' }
  $hr = [OldJobMaintenance]::DeleteAppContainerProfile($p.moniker)
  if ($hr -lt 0) { throw "PROFILE_DELETE_FAILED: $($p.moniker) $hr" }
  if (Test-Path -LiteralPath "$mapping\$($p.sid)") { throw 'PROFILE_STILL_PRESENT' }
  @{ sid=$p.sid; moniker=$p.moniker; deleted=$true } | ConvertTo-Json -Compress | Add-Content -LiteralPath $journal -Encoding UTF8
}
foreach ($r in $records) {
  if ([OldJobMaintenance]::Identity($r.path) -ne $r.identity -or (Get-Acl -LiteralPath $r.path).Sddl -ne $r.afterSddl) { throw 'FINAL_IDENTITY_OR_ACL_CHANGED' }
  if (-not $r.directory -and (Get-FileHash -LiteralPath $r.path).Hash -ne $r.sha256) { throw 'FINAL_CONTENT_CHANGED' }
}
@{ status='passed'; finishedAt=[DateTimeOffset]::Now.ToString('o'); affected=$records.Count; removedAces=($records | Measure-Object removed -Sum).Sum; deletedProfiles=$profiles.Count-$formallyRecovered.Count; formallyRecoveredProfiles=$formallyRecovered.Count; contentUnchanged=$true; otherPermissionsUnchanged=$true } |
  ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidence 'result.json') -Encoding UTF8
