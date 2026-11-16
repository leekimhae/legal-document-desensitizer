param(
 [Parameter(Mandatory)][string]$ToolRoot,
 [Parameter(Mandatory)][string]$ManifestPath,
 [Parameter(Mandatory)][string]$ManifestSha256,
 [Parameter(Mandatory)][string]$EntryFile,
 [Parameter(Mandatory)][string]$RunDir,
 [Parameter(Mandatory)][string]$Install
)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ToolRoot=[IO.Path]::GetFullPath($ToolRoot).TrimEnd('\')
$RunDir=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
if($RunDir -ine $ToolRoot){throw 'RUN_DIR_MUST_MATCH_CHECKED_TOOL_ROOT'}
if($EntryFile -cnotmatch '^[a-z][a-z0-9-]*\.ps1$'){throw 'UNSAFE_ENTRY_FILE'}
if([IO.Path]::GetFullPath($ManifestPath) -ine (Join-Path $ToolRoot 'manifest.json')){throw 'MANIFEST_MUST_BE_IN_TOOL_ROOT'}
function Get-CheckedSha([byte[]]$Bytes){$hash=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($hash.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}}
$cursor=$ToolRoot
while($cursor){if([IO.File]::GetAttributes($cursor) -band [IO.FileAttributes]::ReparsePoint){throw 'TOOL_ROOT_REPARSE_FORBIDDEN'};$cursor=[IO.Path]::GetDirectoryName($cursor)}
if([IO.File]::GetAttributes($ManifestPath) -band [IO.FileAttributes]::ReparsePoint){throw 'MANIFEST_REPARSE_FORBIDDEN'}
$manifestBytes=[IO.File]::ReadAllBytes($ManifestPath)
if($ManifestSha256 -cnotmatch '^[a-f0-9]{64}$' -or (Get-CheckedSha $manifestBytes) -cne $ManifestSha256){throw 'MANIFEST_SHA256_DIFFERS'}
$manifest=[Text.Encoding]::UTF8.GetString($manifestBytes).TrimStart([char]0xfeff)|ConvertFrom-Json
$checker=Join-Path $ToolRoot 'verify-dependencies.ps1'
$pin=@($manifest.files|Where-Object name -ceq 'verify-dependencies.ps1')
if($pin.Count -ne 1 -or ([IO.File]::GetAttributes($checker) -band [IO.FileAttributes]::ReparsePoint)){throw 'DEPENDENCY_CHECKER_SHA256_DIFFERS'}
$checkerBytes=[IO.File]::ReadAllBytes($checker)
if((Get-CheckedSha $checkerBytes) -cne $pin[0].sha256){throw 'DEPENDENCY_CHECKER_SHA256_DIFFERS'}
# This is the only code loaded before the full gate. It parses tools as data.
$verified=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($checkerBytes).TrimStart([char]0xfeff))) -ToolRoot $ToolRoot -ManifestPath $ManifestPath -EntryFile $EntryFile)
if($verified.Count -ne 1 -or $verified[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# No UI/business tool is read as executable until every listed file has passed.
$entry=Join-Path $ToolRoot $EntryFile
& ([scriptblock]::Create([IO.File]::ReadAllText($entry)))
