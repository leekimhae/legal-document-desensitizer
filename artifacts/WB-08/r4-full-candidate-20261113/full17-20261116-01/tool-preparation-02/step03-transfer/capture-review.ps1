# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'capture-review.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
# Reads only this round's positive case. No UI action or business IPC is sent.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Get-R17Scope
if($scope.workspaceId -notmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'R17_CAPTURE_WORKSPACE_ID'}
$caseRoot=Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $scope.workspaceId
$report=[ordered]@{run='full17-20261116-01';live=$null;capturedUtc=$null;workspaceId=$scope.workspaceId;publishRoot=$scope.publishRoot;caseRoot=$caseRoot;complete=$true;sources=@();directories=@();errors=@();missing=@();ledgerMetadata=@();ui=$null}

function Assert-R17CapturePath([string]$Path) {
    $pathFull=[IO.Path]::GetFullPath($Path)
    $caseFull=[IO.Path]::GetFullPath($caseRoot).TrimEnd('\')
    if($pathFull -ine $caseFull -and !$pathFull.StartsWith($caseFull+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'R17_CAPTURE_OUTSIDE_CURRENT_CASE'}
    $current=$pathFull
    do{
        if(Test-Path -LiteralPath $current){
            $info=Get-Item -LiteralPath $current -Force -ErrorAction Stop
            if($info.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'R17_CAPTURE_PATH_IS_REPARSE'}
        }
        if($current -ieq $caseFull){break}
        $current=[IO.Path]::GetDirectoryName($current)
    }while($current)
}

function Add-R17CaptureSource([string]$Path) {
    $pathFull=[IO.Path]::GetFullPath($Path)
    $caseFull=[IO.Path]::GetFullPath($caseRoot).TrimEnd('\')+'\'
    if(!$pathFull.StartsWith($caseFull,[StringComparison]::OrdinalIgnoreCase)){throw 'R17_CAPTURE_OUTSIDE_CURRENT_CASE'}
    if(![IO.File]::Exists($pathFull)){$report.missing+=@($pathFull);return}
    try{
        Assert-R17CapturePath $pathFull
        $before=Get-Item -LiteralPath $pathFull -Force -ErrorAction Stop
        if($before.PSIsContainer -or ($before.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'R17_CAPTURE_SOURCE_IS_NOT_PLAIN_FILE'}
        $share=[IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete
        $stream=[IO.File]::Open($pathFull,[IO.FileMode]::Open,[IO.FileAccess]::Read,$share)
        $memory=New-Object IO.MemoryStream
        try{$stream.CopyTo($memory);$bytes=$memory.ToArray()}finally{$stream.Dispose();$memory.Dispose()}
        $after=Get-Item -LiteralPath $pathFull -Force -ErrorAction Stop
        $stable=($before.Length -eq $bytes.Length -and $after.Length -eq $bytes.Length -and $before.LastWriteTimeUtc.Ticks -eq $after.LastWriteTimeUtc.Ticks)
        $hash=[Security.Cryptography.SHA256]::Create()
        try{$digest=[BitConverter]::ToString($hash.ComputeHash($bytes)).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
        $report.sources+=@([ordered]@{path=$pathFull;bytes=$bytes.Length;sha256=$digest;base64=[Convert]::ToBase64String($bytes);stable=$stable})
        if(!$stable){$report.complete=$false}
    }catch{$report.complete=$false;$report.errors+=@([ordered]@{path=$pathFull;message=$_.Exception.Message;type=$_.Exception.GetType().FullName})}
}

function Read-R17CaptureDirectory([string]$Path) {
    try{
        Assert-R17CapturePath $Path
        $dir=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
        if(!$dir.PSIsContainer){throw 'R17_CAPTURE_PATH_NOT_DIRECTORY'}
        if($dir.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'R17_CAPTURE_DIRECTORY_IS_REPARSE'}
        $entries=@(Get-ChildItem -LiteralPath $Path -Force -ErrorAction Stop)
        $report.directories+=@([ordered]@{path=$Path;present=$true;entries=@($entries|ForEach-Object {[ordered]@{name=$_.Name;isDirectory=$_.PSIsContainer;reparse=([bool]($_.Attributes -band [IO.FileAttributes]::ReparsePoint))}});enumerationComplete=$true;error=$null})
        $entries
    }catch{
        if($_.CategoryInfo.Category -eq [Management.Automation.ErrorCategory]::ObjectNotFound -and $_.Exception -is [Management.Automation.ItemNotFoundException]){
            $report.missing+=@($Path);$report.directories+=@([ordered]@{path=$Path;present=$false;absentReason='NOT_FOUND';entries=@();enumerationComplete=$true;error=$null});return @()
        }
        $report.complete=$false;$report.errors+=@([ordered]@{path=$Path;message=$_.Exception.Message});$report.directories+=@([ordered]@{path=$Path;present=$null;entries=@();enumerationComplete=$false;error=$_.Exception.Message});@()
    }
}

Add-R17CaptureSource (Join-Path $caseRoot 'storage-format.v2.json')
Add-R17CaptureSource (Join-Path $caseRoot '00_任务配置\current.json')
$audit=Join-Path $caseRoot '04_审计与恢复'
foreach($file in (Read-R17CaptureDirectory $audit)){
    if(!$file.PSIsContainer -and $file.Name -match '^(decision(?:-v2)?|batch|manual)-(?:header|\d{6}-[a-f0-9]{16})\.json$'){Add-R17CaptureSource $file.FullName}
}
foreach($resource in @('policy','scan','resolve')){
    $root=Join-Path (Join-Path $audit 'state-v2') $resource
    foreach($entry in (Read-R17CaptureDirectory (Join-Path $root 'successors'))){
        if(!$entry.PSIsContainer -and $entry.Name -match '^next-[a-f0-9]{64}\.json$'){Add-R17CaptureSource $entry.FullName}
    }
    foreach($generation in (Read-R17CaptureDirectory (Join-Path $root 'objects'))){
        if(!$generation.PSIsContainer -or $generation.Name -notmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){continue}
        if($generation.Attributes -band [IO.FileAttributes]::ReparsePoint){$report.complete=$false;continue}
        Add-R17CaptureSource (Join-Path $generation.FullName 'container.json')
    }
    $legacyPath=if($resource -eq 'policy'){Join-Path $caseRoot '00_任务配置\policy.commit.json'}else{Join-Path (Join-Path $audit $resource) 'receipt.commit.json'}
    Add-R17CaptureSource $legacyPath
}
foreach($name in @('.idempotency.v2.jsonl','.idempotency.append.v2.jsonl')){
    $path=Join-Path (Join-Path $audit 'state-v2') $name
    if(![IO.File]::Exists($path)){continue}
    try{
        Assert-R17CapturePath $path
        $lines=@([IO.File]::ReadAllLines($path)|Where-Object {$_.Trim()}|ForEach-Object {$_|ConvertFrom-Json})
        $report.ledgerMetadata+=@([ordered]@{path=$path;rows=@($lines|ForEach-Object {[ordered]@{seq=$_.seq;action=$_.action;operationId=$_.operationId;state=$_.state}})})
        if(@($lines|Where-Object {$_.action -notmatch '^(policy\.|scan\.|resolve\.|review\.decide$|batch\.apply$|manual\.)'}).Count -eq 0){Add-R17CaptureSource $path}
    }catch{$report.complete=$false;$report.errors+=@([ordered]@{path=$path;message=$_.Exception.Message})}
}
try{$report.ui=Get-R17View}catch{$report.complete=$false;$report.errors+=@([ordered]@{path='UI';message=$_.Exception.Message})}
$config=Join-Path $caseRoot '00_任务配置'
foreach($file in (Read-R17CaptureDirectory $config)){
    if(!$file.PSIsContainer -and $file.Name -in @('review-salt.json','decision-generation.json')){Add-R17CaptureSource $file.FullName}
}
$liveProcess=Get-Process -Id $scope.product.mainPid -ErrorAction Stop
$report.live=[ordered]@{pid=$liveProcess.Id;uiPid=(Get-R17Main).Current.ProcessId;startedUtc=$liveProcess.StartTime.ToUniversalTime().ToString('o');exe=$liveProcess.Path;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;session=$liveProcess.SessionId;elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}
$report.capturedUtc=[datetime]::UtcNow.ToString('o')
$destination=Join-Path $RunDir ('review-capture-'+[datetime]::UtcNow.ToString('yyyyMMddTHHmmssfffffffZ')+'.json')
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($report|ConvertTo-Json -Depth 50))
$stream=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
[ordered]@{path=$destination;workspaceId=$scope.workspaceId;complete=$report.complete;sources=$report.sources.Count;errors=$report.errors;missing=$report.missing;ledgerRows=@($report.ledgerMetadata|ForEach-Object {$_.rows.Count})}
