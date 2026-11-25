param(
  [Parameter(Mandatory=$true)][string]$RunId,
  [Parameter(Mandatory=$true)][string]$OriginRoot,
  [Parameter(Mandatory=$true)][string]$OrdinaryRoot,
  [Parameter(Mandatory=$true)][string]$MineruRoot,
  [Parameter(Mandatory=$true)][string]$OrdinaryJobSid,
  [Parameter(Mandatory=$true)][string]$MineruJobSid,
  [Parameter(Mandatory=$true)][string]$TokenSid
)
$ErrorActionPreference = 'Stop'

function Assert-PlainDirectory([string]$Path) {
  if (-not [IO.Path]::IsPathRooted($Path) -or [IO.Path]::GetFullPath($Path) -cne $Path -or
      $null -eq [IO.Path]::GetDirectoryName($Path)) { throw 'CANONICAL_DIRECTORY_REQUIRED' }
  for ($cursor = $Path; $null -ne $cursor; $cursor = [IO.Path]::GetDirectoryName($cursor)) {
    $attributes = [IO.File]::GetAttributes($cursor)
    if (($attributes -band [IO.FileAttributes]::ReparsePoint) -or -not ($attributes -band [IO.FileAttributes]::Directory)) {
      throw 'PLAIN_DIRECTORY_REQUIRED'
    }
  }
}

function Get-RoleObservation([string]$Target, [string]$ExpectedSid) {
  Assert-PlainDirectory $Target
  $watcher = [IO.FileSystemWatcher]::new([IO.Path]::GetDirectoryName($Target), '*')
  try {
    $watcher.NotifyFilter = [IO.NotifyFilters]::Security
    $watcher.EnableRaisingEvents = $true
    $access = [Security.AccessControl.AccessControlSections]::Access
    $dacl = [IO.Directory]::GetAccessControl($Target, $access)
    foreach ($rule in $dacl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
      if ($rule.IdentityReference.Value -ceq $ExpectedSid) { throw 'JOB_SID_PRESENT_AT_BASELINE' }
    }
    $encoder = [Text.Encoding]::UTF8
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
      $raw = $encoder.GetBytes($dacl.GetSecurityDescriptorSddlForm($access))
      $hash = [BitConverter]::ToString($sha.ComputeHash($raw)).Replace('-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }
    Assert-PlainDirectory $Target
    return @{target=$Target; expectedSid=$ExpectedSid; daclSha256=$hash;
      parentWatchOpened=$true; readControl=$true; jobSidAbsent=$true}
  } finally { $watcher.Dispose() }
}

if ($RunId -cnotmatch '^[a-zA-Z0-9-]{1,80}$') { throw 'SCOPED_RUN_REQUIRED' }
$sidPattern = '^S-1-15-2-(?:[0-9]+-){6}[0-9]+$'
if ($OrdinaryJobSid -cnotmatch $sidPattern -or $MineruJobSid -cnotmatch $sidPattern -or $OrdinaryJobSid -ceq $MineruJobSid) {
  throw 'TWO_DISTINCT_JOB_SIDS_REQUIRED'
}
Assert-PlainDirectory $OriginRoot
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
try {
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or
      $identity.User.Value -cne $TokenSid -or $TokenSid -cnotmatch '^S-1-5-21-(?:[0-9]+-){3}[0-9]+$') {
    throw 'EXPECTED_ORDINARY_TOKEN_REQUIRED'
  }
  $scriptSha = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant()
  $observations = @{
    ordinary = Get-RoleObservation $OrdinaryRoot $OrdinaryJobSid
    mineru = Get-RoleObservation $MineruRoot $MineruJobSid
  }
  if ((Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $scriptSha) {
    throw 'PREFLIGHT_TOOL_CHANGED'
  }
  @{schemaVersion=1; kind='c04-acl-readonly-preflight'; runId=$RunId; originRoot=$OriginRoot;
    tokenSid=$TokenSid; elevated=$false; scriptSha256=$scriptSha; accessCheck='READ_CONTROL_AND_WATCH_PARENT';
    roles=$observations} | ConvertTo-Json -Depth 4 -Compress
} finally { $identity.Dispose() }
