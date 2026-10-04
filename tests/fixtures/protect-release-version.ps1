param([Parameter(Mandatory=$true)][string]$Version)
$ErrorActionPreference = 'Stop'
$path = [IO.Path]::GetFullPath($Version)
$temporaryParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
if (-not $path.StartsWith($temporaryParent, [StringComparison]::OrdinalIgnoreCase) -or
    $path -notmatch '\\(?:wb04a-rollback-job-[^\\]+\\publication|t025-recovery-[^\\]+\\publish)\\02_Agent脱敏材料\\versions\\[a-f0-9-]{36}$') {
  throw 'Fixture path outside owned rollback version'
}
$info = Get-Item -LiteralPath $path -Force
if (-not $info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  throw 'Fixture version is not a plain directory'
}
# Match the protected staging DACL that the real publisher renames to a version.
# This synthetic former-job SID grants no permission outside this owned fixture.
$security = New-Object Security.AccessControl.DirectorySecurity
$security.SetSecurityDescriptorSddlForm('D:P(A;OICI;FA;;;S-1-15-2-111-222-333-444-555-666-777)(A;OICI;FA;;;OW)(A;OICI;FA;;;SY)')
Set-Acl -LiteralPath $path -AclObject $security
$verified = Get-Acl -LiteralPath $path
if (-not $verified.AreAccessRulesProtected) { throw 'Fixture protection not applied' }
Write-Output $verified.Sddl
