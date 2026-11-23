# Read-only UI capture for the host's pure step03 guard. No navigation, click,
# business IPC or case write. Preserve this output before interpreting it.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Assert-R18ActiveCase
$view=Get-R18View
$main=Get-R18Main
function Read-R18Step03Panel([string[]]$Names) {
    $roots=@($main.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {
        $_.Current.ControlType.ProgrammaticName -ceq 'ControlType.Group' -and $Names -ccontains $_.Current.Name
    })
    if($roots.Count -eq 0){return [ordered]@{present=$false;rows=@();alerts=@();count=0}}
    if($roots.Count -ne 1){throw ('R18_STEP03_PANEL_COUNT='+$roots.Count+' names='+($Names -join '|'))}
    $elements=@($roots[0])+@($roots[0].FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))
    $rows=@($elements|ForEach-Object {[ordered]@{name=$_.Current.Name;type=$_.Current.ControlType.ProgrammaticName.Replace('ControlType.','');
        id=$_.Current.AutomationId;className=$_.Current.ClassName;enabled=$_.Current.IsEnabled;offscreen=$_.Current.IsOffscreen}})
    $alerts=@($rows|Where-Object {$_.name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]|识别回执已失效|"code"\s*:\s*"invalid_' -or $_.className -match 'workspace-error'}|ForEach-Object {$_.name}|Select-Object -Unique)
    [ordered]@{present=$true;rows=$rows;alerts=$alerts;count=$rows.Count}
}
$recognition=Read-R18Step03Panel @('选择类别并查看识别建议')
$actions=Read-R18Step03Panel @('逐项核对替换建议')
$snapshot=Read-R18Step03Panel @('本页暂停读取','正在读取本案件的复核状态','这一步读不出结果','复核进度')
$scoped=@($recognition.alerts)+@($actions.alerts)+@($snapshot.alerts)
$other=@($view.errors|Where-Object {$scoped -cnotcontains $_})
[ordered]@{capturedUtc=[datetime]::UtcNow.ToString('o');uiOnly=$true;workspaceId=$scope.workspaceId;publishRoot=$scope.publishRoot;
    choices=@(Get-R18PolicyChoices);panels=[ordered]@{recognition=$recognition;reviewActions=$actions;reviewSnapshot=$snapshot;otherAlerts=$other};
    originalView=$view;rawSnapshot='NOT_CAPTURED';businessWrite=$false;navigation=$false}
