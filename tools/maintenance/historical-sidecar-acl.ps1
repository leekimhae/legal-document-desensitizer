Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-OldJobProfiles($Profiles) {
  if (@($Profiles).Count -ne 302) { throw 'PROFILE_COUNT_CHANGED' }
  $seen = @{}
  foreach ($p in $Profiles) {
    if ($p.moniker -notmatch '^caseredactor\.job\.[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' -or
        $p.sid -notmatch '^S-1-15-2-\d+(-\d+){6}$' -or $seen.ContainsKey($p.sid)) { throw 'PROFILE_SCOPE_INVALID' }
    $seen[$p.sid] = $true
  }
  return $seen
}

function Remove-ExplicitJobAces([string]$Sddl, $SidSet) {
  $sd = [System.Security.AccessControl.RawSecurityDescriptor]::new($Sddl)
  $removed = 0
  for ($i = $sd.DiscretionaryAcl.Count - 1; $i -ge 0; $i--) {
    $ace = $sd.DiscretionaryAcl[$i]
    if ($ace -is [System.Security.AccessControl.KnownAce] -and $SidSet.ContainsKey($ace.SecurityIdentifier.Value) -and
        -not ([int]$ace.AceFlags -band [int][System.Security.AccessControl.AceFlags]::Inherited)) {
      $sd.DiscretionaryAcl.RemoveAce($i); $removed++
    }
  }
  return @{ sddl = $sd.GetSddlForm([System.Security.AccessControl.AccessControlSections]::All); removed = $removed }
}

function Assert-PlainOwnedPath([string]$Path, [string]$Root) {
  $full = [IO.Path]::GetFullPath($Path)
  $base = [IO.Path]::GetFullPath($Root).TrimEnd('\')
  if ($full -ne $base -and -not $full.StartsWith($base + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'PATH_OUTSIDE_ROOT' }
  $current = $full
  while ($current.Length -ge $base.Length) {
    $item = Get-Item -LiteralPath $current -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'REPARSE_TARGET' }
    if ($current -eq $base) { break }
    $current = [IO.Path]::GetDirectoryName($current)
  }
  return $full
}

function Assert-NoNativeJobs {
  $active = @(Get-Process | Where-Object { $_.ProcessName -match '^(python|pythonw|electron|SidecarHost|MineruHost|PathBroker)$' })
  if ($active.Count) { throw ('ACTIVE_NATIVE_JOBS: ' + ($active.Id -join ',')) }
}
