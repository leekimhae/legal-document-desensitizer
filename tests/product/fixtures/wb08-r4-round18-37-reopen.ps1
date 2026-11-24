param([int]$AppPid,[string]$RunDir,[string]$CurrentRunner,[string]$PriorRunner,[string]$Mode)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
Add-Type -Path (Join-Path $CurrentRunner 'native-dialog.cs')
$app=Get-Process -Id $AppPid
$Install=Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $app.Path))
try {
    $readyDeadline=[Diagnostics.Stopwatch]::StartNew()
    do {$app.Refresh();$mainHandle=$app.MainWindowHandle;if($mainHandle){break};Start-Sleep -Milliseconds 100}while($readyDeadline.ElapsedMilliseconds -lt 20000)
    if(!$mainHandle){throw 'FIXTURE_MAIN_WINDOW_MISSING'}
    $life=@{active=$true;anchor=@{mainPid=$AppPid;handle=$mainHandle.ToInt64();startedUtc=$app.StartTime.ToUniversalTime().ToString('o')}}
    $stepProgress=@{phase='request';readbackFacts=@{}}
    $pickerStepProgress=@{phase='request'}
    $pickerProgress=@{}
    $config=@{steps=@(@{id='open-recovery'},@{id='open-original'})}
    foreach($name in 'later-ui.ps1','create-dialog.ps1','native-path.ps1','fault.ps1','picker-fault.ps1'){
        . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir $name),[Text.Encoding]::UTF8)))
    }
    function Get-R18Main{[Windows.Automation.AutomationElement]::FromHandle($mainHandle)}
    function Get-R18LaterScope{ $script:fixtureScope }
    $script:fixtureScope=[IO.File]::ReadAllText((Join-Path $RunDir 'case.json'),[Text.Encoding]::UTF8)|ConvertFrom-Json
    $seed=$script:fixtureScope
    $state=Wait-R18UiRead {Read-R18ReopenControls (Get-R18Main) $seed.workspaceId} 'FIXTURE_TOOLS_MISSING' 12000 -RetryBusyCom
    $initial=$state.expanded
    if($Mode -cin 'collapsed','old-collapsed'){
        $state=Wait-R18UiRead {
            $probe=Read-R18ReopenControls (Get-R18Main) $seed.workspaceId
            if($probe.expanded -and $probe.openEnabled){$probe}
        } 'FIXTURE_OPEN_NOT_READY' 12000 -RetryBusyCom
        $state.summary.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Collapse()
        $state=Wait-R18UiRead {
            $probe=Read-R18ReopenControls (Get-R18Main) $seed.workspaceId
            if(!$probe.expanded -and !$probe.open.Count){$probe}
        } 'FIXTURE_COLLAPSE_MISSING' 6000 -RetryBusyCom
    }
    if($Mode -ceq 'wrong-window'){$life.anchor.handle++}
    if($Mode -ceq 'old-collapsed'){
        $source=[scriptblock]::Create([IO.File]::ReadAllText((Join-Path $PriorRunner 'later-ui.ps1'),[Text.Encoding]::UTF8))
        $definition=$source.Ast.Find({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq 'Open-R18PositiveCase'},$false)
        . ([scriptblock]::Create($definition.Extent.Text))
    }
    $action=if($Mode -ceq 'expanded'){'open-original'}else{'open-recovery'}
    $stage=@{id=$action}
    $preExpanded=$state.expanded
    $oldRegexMatches=$state.summary.get_Current().get_Name() -cmatch '^案件与工作区'
    $fault=$null;$result=$null
    try{$result=Open-R18PositiveCase $action}
    catch{$fault=Get-R18PickerStepFault $_ $action $pickerStepProgress;$failure=$_.Exception.Message}
    $wrongScopeFault=$null;$wrongScopeDiagnostics=$null
    if($Mode -ceq 'wrong-workspace' -and $result.status -ceq 'OPEN_SUBMITTED'){
        $script:fixtureScope=[IO.File]::ReadAllText((Join-Path $RunDir 'other.json'),[Text.Encoding]::UTF8)|ConvertFrom-Json
        Set-R18StepPhase 'request'
        try{$null=Open-R18PositiveCase 'open-original'}
        catch{$wrongScopeFault=$_.Exception.Message;$wrongScopeDiagnostics=Get-R18ReadbackDiagnostics 'open-picker'}
    }
    [ordered]@{initialExpanded=$initial;preExpanded=$preExpanded;oldRegexMatches=$oldRegexMatches;
        status=$result.status;reason=$result.reason;workspaceMatched=($result.workspaceId -ceq $seed.workspaceId);
        fault=$fault;failure=$failure;wrongScopeFault=$wrongScopeFault;wrongScopeDiagnostics=$wrongScopeDiagnostics;
        pickerBound=($pickerProgress.binding -ne $null);facts=$stepProgress.readbackFacts;
        intentLeaves=@(Get-ChildItem -LiteralPath $RunDir -File -Filter '*.intent.json'|Select-Object -ExpandProperty Name | Sort-Object)}|ConvertTo-Json -Depth 9 -Compress
} finally {
    if(!$app.HasExited){
        if($pickerProgress.binding){$null=Invoke-R18CreateCancellation $pickerProgress.binding}
        [void]$app.CloseMainWindow()
        if(!$app.WaitForExit(14000)){throw 'FIXTURE_CLOSE_TIMEOUT'}
    }
}
