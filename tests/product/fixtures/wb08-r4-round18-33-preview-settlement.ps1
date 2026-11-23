param([Parameter(Mandatory)][string]$RunDir, [ValidateSet('invoked','blocked')][string]$Mode='invoked')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase

$buttonReceiptExpression=$null
foreach($leaf in 'controls.ps1','review-ui.ps1','preview-ui.ps1','fault.ps1'){
    $ast=[scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir $leaf),[Text.Encoding]::UTF8)).Ast
    foreach($definition in $ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
        . ([scriptblock]::Create($definition.Extent.Text))
        if($definition.Name -ceq 'Invoke-R18Button'){
            # Evaluate the locked button helper's own success-return expression.
            $buttonReceiptExpression=[scriptblock]::Create($definition.Body.EndBlock.Statements[-1].Extent.Text)
        }
    }
}
if(!$buttonReceiptExpression){throw 'MISSING_BUTTON_RECEIPT_EXPRESSION'}
$config=[IO.File]::ReadAllText((Join-Path $RunDir 'runner-config.json'))|ConvertFrom-Json
$stepProgress=@{phase='preview-entry';readbackFacts=@{}}
$fixture=@{invocations=0;afterReads=0;beforeReads=0;caseBindings=0;receiptType=$null;originalReceipt=$null}
$window=[pscustomobject]@{}
$window|Add-Member ScriptMethod FindAll {}
$label='生成 OCR 坐标建议'

function Wait-R18Control {$true}
function Assert-R18ActiveCase {
    $fixture.caseBindings++
    @{product=@{mainPid=1}}
}
function Get-R18BoundMain {$window}
function Get-R18Area {$window}
function Get-R18PreviewRows {
    if(!$fixture.invocations){
        $fixture.beforeReads++
        @{name=$label;type='Button';enabled=$true}
        return
    }
    $fixture.afterReads++
    $read=$fixture.afterReads
    @{name=$label;type='Button';enabled=($read -ne 2)}
    if($read -eq 1){@{name='正在核对案件盘上状态…';type='Text'}}
    if($read -ne 3){@{name='OCR 建议：1 份材料、2 页，4 个建议框；0 行尚需复核。';type='Text'}}
}
function Invoke-R18Button($Pattern,$ActionId,$Area){
    $fixture.invocations++
    $event=@{actionId=$ActionId;control=$label}
    $expectedWorkspace='local-synthetic'
    $finalPath='local-synthetic'
    $receipt=if($Mode -ceq 'invoked'){
        & $buttonReceiptExpression
    }else{
        [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;reason='TARGET_DISABLED_OR_UNAVAILABLE'}
    }
    $fixture.receiptType=$receipt.GetType().FullName
    $fixture.originalReceipt=$receipt|ConvertTo-Json -Depth 8 -Compress|ConvertFrom-Json
    $receipt
}

$settledReceipt=Invoke-R18PreviewAction suggestion
[ordered]@{receipt=$settledReceipt;originalReceipt=$fixture.originalReceipt;receiptType=$fixture.receiptType;
    invocations=$fixture.invocations;beforeReads=$fixture.beforeReads;afterReads=$fixture.afterReads;
    caseBindings=$fixture.caseBindings} | ConvertTo-Json -Depth 8 -Compress
