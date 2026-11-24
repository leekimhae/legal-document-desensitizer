param([string]$RunnerRoot,[ValidateSet('preview','engine')][string]$Gate)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.ToString() -notlike '5.1.*'){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
Add-Type -TypeDefinition @'
public sealed class ReadbackFixtureFaultingNode {
    private readonly System.Exception failure;
    public ReadbackFixtureFaultingNode(System.Exception failure) { this.failure = failure; }
    public object Current { get { throw failure; } }
}
'@
foreach($leaf in 'controls.ps1','review-ui.ps1','preview-ui.ps1','fault.ps1'){
    $source=[IO.File]::ReadAllText((Join-Path $RunnerRoot $leaf),[Text.Encoding]::UTF8)
    $ast=[scriptblock]::Create($source).Ast
    foreach($fn in $ast.FindAll({param($entry) $entry -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
        . ([scriptblock]::Create($fn.Extent.Text))
    }
}

# The wait, sample parsing and sanitization are the actual runner functions.
# Only the UIA window and the returned tree are simulated.
function New-FixtureNode($Name,$Type,[bool]$IsPassword=$false){
    $node=[pscustomobject]@{Current=[pscustomobject]@{Name=$Name;ControlType=[Windows.Automation.ControlType]::$Type;
        IsEnabled=$true;IsPassword=$IsPassword;IsOffscreen=$false}}
    $node.Current|Add-Member ScriptMethod get_Name {$this.Name}
    $node.Current|Add-Member ScriptMethod get_ControlType {$this.ControlType}
    $node.Current|Add-Member ScriptMethod get_IsEnabled {$this.IsEnabled}
    $node.Current|Add-Member ScriptMethod get_IsPassword {$this.IsPassword}
    $node.Current|Add-Member ScriptMethod get_IsOffscreen {$this.IsOffscreen}
    $node|Add-Member ScriptMethod get_Current {$this.Current}
    $node|Add-Member ScriptMethod GetRuntimeId { @(42,17) }
    $node|Add-Member ScriptMethod FindAll {}
    $node
}
$label=if($Gate -ceq 'preview'){'生成安全图片'}else{'发布当前计划'}
$control=New-FixtureNode $label Button
$resultRow=New-FixtureNode '已提交安全图片清单 1234567890abcdef…；展示前逐页复核来源和文件。' Text
$blockedRow=New-FixtureNode '有阻断项' Text
$alert=New-FixtureNode 'synthetic private text (PUBLICATION_BLOCKED) (lower)' Text
$alert|Add-Member ScriptMethod FindAll {
    if($state.event -ceq 'alert-stale'){throw [Runtime.InteropServices.COMException]::new('private alert text',[int]0x8001010A)}
} -Force
$stale=[ReadbackFixtureFaultingNode]::new([Windows.Automation.ElementNotAvailableException]::new('private node text'))
$busyRow=[ReadbackFixtureFaultingNode]::new([Runtime.InteropServices.COMException]::new('private property text',[int]0x8001010A))
$panel=[pscustomobject]@{}
$panel|Add-Member ScriptMethod FindAll {
    param($scope,$condition)
    $kind=$state.event
    if($condition -is [Windows.Automation.AndCondition]){
        if($kind -ceq 'ambiguous'){@($control,$control);return}
        if($kind -ceq 'secret-field'){New-FixtureNode $label Edit $true;return}
        $control
        return
    }
    if($condition -is [Windows.Automation.PropertyCondition]){
        if($condition.Value -cin 'workspace-error','release-error' -and $kind -cin 'alert','alert-stale'){$alert}
        return
    }
    if($kind -ceq 'tree-empty'){return}
    if($kind -ceq 'find-com'){throw [Runtime.InteropServices.COMException]::new('private COM text',[int]0x8001010A)}
    if($kind -ceq 'blocked'){ $blockedRow }
    $control
    $resultRow
    if($kind -ceq 'stale-row'){$stale}
    if($kind -ceq 'property-com'){$busyRow}
    if($kind -ceq 'ambiguous'){$control}
}

function Get-R18BoundMain($Product,$FailureCode) {
    if($Product.mainPid -ne 123 -or $Product.handle -ne 17){throw 'FIXTURE_SCOPE'}
    if($state.event -ceq 'drift'){throw $FailureCode}
    $panel
}
function Get-R18Area($Name,$Main){
    switch -CaseSensitive ($state.event){
        'area-missing' {throw 'R18_AREA_COUNT=0'}
        'area-ambiguous' {throw 'R18_AREA_COUNT=2'}
        'element-gone' {throw [Windows.Automation.ElementNotAvailableException]::new('private element text')}
        'com-stale' {throw [Runtime.InteropServices.COMException]::new('private COM text',[int]0x80040201)}
        'com-retry' {throw [Runtime.InteropServices.COMException]::new('private COM text',[int]0x80010109)}
        'com-rejected' {throw [Runtime.InteropServices.COMException]::new('private COM text',[int]0x80010001)}
        'com-hard' {throw [Runtime.InteropServices.COMException]::new('private COM text',[int]0x80010108)}
        'native-prompt' {throw 'NATIVE_SECRET_PROMPT_ACTIVE_USER_INPUT_ONLY'}
    }
    $Main
}
function Assert-R18NoSecretPrompt {
    if($state.event -ceq 'native-prompt'){throw 'NATIVE_SECRET_PROMPT_ACTIVE_USER_INPUT_ONLY'}
}

# An injected boundary counts each poll, including observations rejected before
# the first tree read. It still calls through to the runner's polling function.
$waitSource=(Get-Command Wait-R18UiRead).ScriptBlock
function Wait-R18UiRead($FixtureProbe,$FixtureCode,[int]$FixtureBudgetMs,[switch]$RetryBusyCom){
    & $waitSource {
        $index=[Math]::Min($state.attempts,$state.events.Count-1)
        $state.event=$state.events[$index]
        $state.attempts++
        & $FixtureProbe
    } $FixtureCode $FixtureBudgetMs -RetryBusyCom:$RetryBusyCom
}
$scope=@{product=@{mainPid=123;handle=17}}
$stages=@(@{id='step05-render'},@{id='step06-publish'})
$scenarios=[ordered]@{}
foreach($name in 'area-missing','tree-empty','element-gone','com-stale','com-retry','com-rejected','find-com','stale-row','property-com'){
    $scenarios[$name]=@('ready',$name,'ready','ready')
}
foreach($name in 'drift','area-ambiguous','ambiguous','alert','alert-stale','native-prompt','com-hard'){
    $scenarios[$name]=@('ready','find-com',$name,'ready','ready')
}
if($Gate -ceq 'engine'){
    $scenarios.blocked=@('ready','find-com','blocked','ready','ready')
    $scenarios['secret-field']=@('ready','find-com','secret-field','ready','ready')
}
$scenarios['timeout']=@('area-missing')
$records=foreach($scenario in $scenarios.Keys){
    $state=@{attempts=0;events=$scenarios[$scenario];event=$null}
    $budget=if($scenario -ceq 'timeout'){350}else{1200}
    $config=@{steps=$stages;timing=@{guestEngineControlMs=$budget}}
    $stepProgress=@{phase='release-ready';readbackFacts=@{}}
    $value=$null;$fault=$null
    try{
        $value=if($Gate -ceq 'preview'){
            Wait-R18PreviewSettlement $scope $label 'render' $budget
        }else{
            Wait-R18EngineControl $label $scope -CheckNativePrompt
        }
    }catch{
        $stage=if($Gate -ceq 'preview'){'step05-render'}else{'step06-publish'}
        $fault=Get-R18StepFault $_ $stage
    }
    [ordered]@{scenario=$scenario;attempts=$state.attempts;accepted=[bool]$value;
        facts=$stepProgress.readbackFacts;fault=$fault}
}
@($records)|ConvertTo-Json -Depth 10 -Compress
