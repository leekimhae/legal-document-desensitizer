# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'step03-readiness.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
# Read-only UI capture for the host's pure step03 guard. No navigation, click,
# business IPC or case write. Preserve this output before interpreting it.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Assert-R16ActiveCase
$view=Get-R16View
$main=Get-R16Main
function Read-R16Step03Panel([string[]]$Names) {
    $roots=@($main.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {
        $_.Current.ControlType.ProgrammaticName -ceq 'ControlType.Group' -and $Names -ccontains $_.Current.Name
    })
    if($roots.Count -eq 0){return [ordered]@{present=$false;rows=@();alerts=@();count=0}}
    if($roots.Count -ne 1){throw ('R16_STEP03_PANEL_COUNT='+$roots.Count+' names='+($Names -join '|'))}
    $elements=@($roots[0])+@($roots[0].FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))
    $rows=@($elements|ForEach-Object {[ordered]@{name=$_.Current.Name;type=$_.Current.ControlType.ProgrammaticName.Replace('ControlType.','');
        id=$_.Current.AutomationId;className=$_.Current.ClassName;enabled=$_.Current.IsEnabled;offscreen=$_.Current.IsOffscreen}})
    $alerts=@($rows|Where-Object {$_.name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]|识别回执已失效|"code"\s*:\s*"invalid_' -or $_.className -match 'workspace-error'}|ForEach-Object {$_.name}|Select-Object -Unique)
    [ordered]@{present=$true;rows=$rows;alerts=$alerts;count=$rows.Count}
}
$recognition=Read-R16Step03Panel @('选择类别并查看识别建议')
$actions=Read-R16Step03Panel @('逐项核对替换建议')
$snapshot=Read-R16Step03Panel @('本页暂停读取','正在读取本案件的复核状态','这一步读不出结果','复核进度')
$scoped=@($recognition.alerts)+@($actions.alerts)+@($snapshot.alerts)
$other=@($view.errors|Where-Object {$scoped -cnotcontains $_})
[ordered]@{capturedUtc=[datetime]::UtcNow.ToString('o');uiOnly=$true;workspaceId=$scope.workspaceId;publishRoot=$scope.publishRoot;
    choices=@(Get-R16PolicyChoices);panels=[ordered]@{recognition=$recognition;reviewActions=$actions;reviewSnapshot=$snapshot;otherAlerts=$other};
    originalView=$view;rawSnapshot='NOT_CAPTURED';businessWrite=$false;navigation=$false}
