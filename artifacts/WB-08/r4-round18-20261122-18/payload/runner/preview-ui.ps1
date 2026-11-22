# UIA only. Loading defines helpers and does not submit an application action.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))

function Get-R18PreviewRows($Root) {
    foreach($element in $Root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)) {
        try {
            $p=$element.Current
            if($p.IsPassword -or !$p.ControlType -or !$p.Name){continue}
            $rectangle=$p.BoundingRectangle
            [ordered]@{name=$p.Name;type=$p.ControlType.ProgrammaticName.Replace('ControlType.','');id=$p.AutomationId;
                enabled=$p.IsEnabled;offscreen=$p.IsOffscreen;rectangle=@($rectangle.X,$rectangle.Y,$rectangle.Width,$rectangle.Height)}
        }catch [Windows.Automation.ElementNotAvailableException]{continue}
    }
}

function Get-R18PreviewView {
    $scope=Assert-R18ActiveCase
    $area=Get-R18Area '核对最终结果与预览'
    $rows=@(Get-R18PreviewRows $area)
    $names=@($rows|ForEach-Object {$_.name})
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;
        errors=@($rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]'});
        busy=($names -ccontains '正在核对案件盘上状态…');
        confirmed=($names -ccontains '已记录这版文本预览的人工确认；发布前仍会核验案件变化。');
        ready=($names -ccontains '当前案件复核检查通过');
        rows=$rows}
}

function Invoke-R18PreviewAction([ValidateSet('suggestion','plan','render','text','confirm','readiness')][string]$Action,[string]$ActionId='') {
    $labels=@{suggestion='生成 OCR 坐标建议';plan='重算最终遮挡计划';render='生成安全图片';
        text='核对当前文本预览';confirm='确认当前文本预览';readiness='复核就绪检查'}
    if(!$ActionId){$ActionId='step05-'+$Action}
    Invoke-R18Button ('^'+[regex]::Escape($labels[$Action])+'$') $ActionId '核对最终结果与预览'
}

function Expand-R18CoordinateTools {
    Expand-R18Summary '^图片坐标建议与区块明细（按需查看）$'
}

function Get-R18MaterialDisplay([string]$Id) {
    if($Id.Length -gt 24){return ('材料 '+$Id.Substring(0,8)+'…'+$Id.Substring($Id.Length-8))}
    '材料 '+$Id
}

function Get-R18SafePageControls {
    $scope=Assert-R18ActiveCase
    $scan=@($scope.materials|Where-Object {$_.name -ceq '06-全新两页扫描-合成.pdf'})
    if($scan.Count -ne 1){throw 'R18_SCAN_MATERIAL_NOT_UNIQUE'}
    $label=Get-R18MaterialDisplay $scan[0].materialId
    $area=Get-R18Area '核对最终结果与预览'
    $rows=@(Get-R18PreviewRows $area)
    [ordered]@{workspaceId=$scope.workspaceId;materialId=$scan[0].materialId;materialLabel=$label;
        buttons=@($rows|Where-Object {$_.type -eq 'Button' -and $_.name -match ('^查看 '+[regex]::Escape($label)+' 第 \d+ 页安全图片$')});
        displayedImages=@($rows|Where-Object {$_.type -eq 'Image' -and $_.name -match '^第 \d+ 页已核验的安全衍生图片$'})}
}

function Show-R18SafeScanPage([ValidateSet(1,2)][int]$Page) {
    $controls=Get-R18SafePageControls
    $name='查看 '+$controls.materialLabel+' 第 '+$Page+' 页安全图片'
    Invoke-R18Button ('^'+[regex]::Escape($name)+'$') ('step05-show-safe-page-'+$Page) '核对最终结果与预览'
}

function Scroll-R18SafePageIntoView([ValidateSet(1,2)][int]$Page) {
    $null=Assert-R18ActiveCase
    $area=Get-R18Area '核对最终结果与预览'
    $image=Find-R18Element $area ('^第 '+$Page+' 页已核验的安全衍生图片$') Image
    $pattern=$null
    if($image.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$pattern)){$pattern.ScrollIntoView()}
    $rectangle=$image.Current.BoundingRectangle
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');image=$image.Current.Name;offscreen=$image.Current.IsOffscreen;
        rectangle=@($rectangle.X,$rectangle.Y,$rectangle.Width,$rectangle.Height);scrollPattern=[bool]$pattern}
}

function Wait-R18PreviewReading([string]$ExpectedText,[int]$Seconds=35) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do {
        $view=Get-R18PreviewView
        if($view.errors.Count){return $view}
        if(!$view.busy -and @($view.rows|Where-Object {$_.name -match $ExpectedText}).Count){return $view}
        Start-Sleep -Milliseconds 500
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    $view
}

function Get-R18ReleaseView {
    $scope=Assert-R18ActiveCase
    $area=Get-R18Area '受控发布'
    $rows=@(Get-R18PreviewRows $area)
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;rows=$rows}
}

function Select-R18ReleaseTab([ValidateSet('发布','签署','授权读取','恢复')][string]$Tab) {
    # Tab changes only switch the view. They create no grant, recovery, release or signature.
    Invoke-R18Button ('^'+[regex]::Escape($Tab)+'$') $stage.id '受控发布'
}

function Set-R18ReleaseReviewer {
    Set-R18Edit '^复核人标识$' 'WB08-final-001' '受控发布'
}

function Invoke-R18ReleaseAction([ValidateSet('status','plan','publish','sign-status','sign')][string]$Action,[string]$ActionId='') {
    $labels=@{status='读取发布状态';plan='检查发布计划';publish='发布当前计划';'sign-status'='读取当前版本';sign='签署当前版本'}
    if(!$ActionId){$ActionId='step06-'+$Action}
    Invoke-R18Button ('^'+[regex]::Escape($labels[$Action])+'$') $ActionId '受控发布'
}

function Get-R18PublishConfirmation {
    $found=@()
    $seen=@{}
    foreach($window in (Get-R18PublicationWindows)) {
        $rows=@(Get-R18PreviewRows $window)
        if(!@($rows|Where-Object {$_.name -like '*确认发布当前已复核的安全材料*'}).Count){continue}
        $buttons=@($window.FindAll([Windows.Automation.TreeScope]::Descendants,
            [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)))
        foreach($button in $buttons){
            if(!$button.Current.IsEnabled -or $button.Current.Name -notmatch '^(确定|确认|OK|是)$'){continue}
            $id=($button.GetRuntimeId() -join '.')
            if(!$seen.ContainsKey($id)){$seen[$id]=$true;$found+=@($button)}
        }
    }
    $found
}

function Get-R18PublicationDialogView {
    $scope=Get-R18Scope
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;windows=@(
        foreach($window in (Get-R18PublicationWindows)) {
            [ordered]@{name=$window.Current.Name;className=$window.Current.ClassName;pid=$window.Current.ProcessId;
                rows=@(Get-R18PreviewRows $window)}
        }
    )}
}

function Confirm-R18PublishDialog {
    $scope=Get-R18Scope
    if(![IO.File]::Exists((Join-Path $RunDir 'step06-publish.intent.json'))){throw 'R18_PUBLISH_ACTION_NOT_RECORDED'}
    $buttons=@(Get-R18PublishConfirmation)
    if($buttons.Count -ne 1){throw "R18_PUBLISH_CONFIRMATION_BUTTON_COUNT=$($buttons.Count)"}
    $record=[ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;
        actionId='step06-confirm-publication';message='确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。';button=$buttons[0].Current.Name}
    $path=Join-Path $RunDir 'step06-confirm-publication.intent.json'
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 5))
    $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
    $buttons[0].GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    $record
}
