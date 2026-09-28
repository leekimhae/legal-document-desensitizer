. "$PSScriptRoot/../../tools/maintenance/historical-sidecar-acl.ps1"
function Equal($Actual, $Expected) { if ($Actual -cne $Expected) { throw "ASSERT: $Actual != $Expected" } }
function Refuses($Action, $Code) { try { & $Action | Out-Null } catch { if ($_.Exception.Message -like "$Code*") { return }; throw }; throw "DID_NOT_REFUSE: $Code" }
$sid = 'S-1-15-2-1-2-3-4-5-6-7'
$other = 'S-1-15-2-8-9-10-11-12-13-14'
$sddl = "O:SYG:SYD:PAI(A;;FR;;;$sid)(A;;FW;;;$sid)(A;;FA;;;SY)(A;ID;FR;;;$sid)(A;;FR;;;$other)"
$result = Remove-ExplicitJobAces $sddl @{ $sid=$true }
Equal $result.removed 2
Equal $result.sddl "O:SYG:SYD:PAI(A;;FA;;;SY)(A;ID;FR;;;$sid)(A;;FR;;;$other)"
Equal (Remove-ExplicitJobAces $result.sddl @{ $sid=$true }).removed 0
$profiles = @(1..302 | ForEach-Object { @{ sid="S-1-15-2-$_-2-3-4-5-6-7"; moniker="caseredactor.job.$([Guid]::NewGuid())" } })
Equal (Assert-OldJobProfiles $profiles).Count 302
Refuses { Assert-OldJobProfiles $profiles[0..300] } 'PROFILE_COUNT_CHANGED'
$profiles[1].sid=$profiles[0].sid
Refuses { Assert-OldJobProfiles $profiles } 'PROFILE_SCOPE_INVALID'
$profiles[1].sid=$other; $profiles[1].moniker='CodexSandbox'
Refuses { Assert-OldJobProfiles $profiles } 'PROFILE_SCOPE_INVALID'
$root = [IO.Path]::GetFullPath("$PSScriptRoot/../..")
Refuses { Assert-PlainOwnedPath ([IO.Path]::GetPathRoot($root)) $root } 'PATH_OUTSIDE_ROOT'
Equal (Assert-PlainOwnedPath $PSScriptRoot $root) $PSScriptRoot
function Get-Item { [pscustomobject]@{ Attributes=[IO.FileAttributes]::ReparsePoint } }
Refuses { Assert-PlainOwnedPath $PSScriptRoot $root } 'REPARSE_TARGET'
Remove-Item Function:\Get-Item
function Get-Process { [pscustomobject]@{ ProcessName='SidecarHost'; Id=1234 } }
Refuses { Assert-NoNativeJobs } 'ACTIVE_NATIVE_JOBS'
function Get-Process { [pscustomobject]@{ ProcessName='unrelated'; Id=1234 } }
Assert-NoNativeJobs
Write-Output 'PASS: exact explicit ACE removal; inherited/other/owner/group preservation; profile scope; path boundary; active process guard'
