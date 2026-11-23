param([Parameter(Mandatory)][string]$RunDir)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase

$actualReturn=$null
foreach($file in 'controls.ps1','review-ui.ps1','preview-ui.ps1','fault.ps1'){
    $ast=[scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir $file),[Text.Encoding]::UTF8)).Ast
    foreach($fn in $ast.FindAll({param($item) $item -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
        . ([scriptblock]::Create($fn.Extent.Text))
        if($fn.Name -ceq 'Invoke-R18Button'){
            $actualReturn=[scriptblock]::Create($fn.Body.EndBlock.Statements[-1].Extent.Text)
        }
    }
}
if(!$actualReturn){throw 'MISSING_PRODUCTION_RECEIPT_EXPRESSION'}
$config=[IO.File]::ReadAllText((Join-Path $RunDir 'runner-config.json'))|ConvertFrom-Json
$stepProgress=@{phase='preview-entry';readbackFacts=@{}}
$fixture=@{invocations=0;dictionary=$false;productionType=$null}
$window=[pscustomobject]@{}
$window|Add-Member ScriptMethod FindAll {}

function Wait-R18Control {$true}
function Assert-R18ActiveCase {@{product=@{mainPid=1}}}
function Get-R18BoundMain {$window}
function Get-R18Area {$window}
function Get-R18PreviewRows {
    @{name='生成 OCR 坐标建议';type='Button';enabled=$true}
    if($fixture.invocations){@{name='OCR 建议：1 份材料、2 页，4 个建议框；0 行尚需复核。';type='Text'}}
}
function Invoke-R18Button($Pattern,$ActionId){
    $fixture.invocations++
    $event=@{actionId=$ActionId;control='生成 OCR 坐标建议'}
    $expectedWorkspace='local-synthetic'
    $finalPath='local-synthetic'
    $row=& $actualReturn
    $fixture.productionType=$row.GetType().FullName
    if(!$fixture.dictionary){return $row}
    $dictionary=@{}
    foreach($property in $row.PSObject.Properties){$dictionary[$property.Name]=$property.Value}
    $dictionary
}

$failure=$null
try{$null=Invoke-R18PreviewAction suggestion}catch{
    $failure=[ordered]@{errorId=$_.FullyQualifiedErrorId;fault=Get-R18StepFault $_ 'step05-suggestion'}
}
if(!$failure){throw 'EXPECTED_PSCUSTOMOBJECT_SET_VALUE_EXCEPTION'}
$productionInvokes=$fixture.invocations
$fixture.invocations=0
$fixture.dictionary=$true
$control=Invoke-R18PreviewAction suggestion
[ordered]@{kind='LOCAL_POWERSHELL_51_WITH_SYNTHETIC_UIA';productionReceiptType=$fixture.productionType;
    productionInvokes=$productionInvokes;productionFailure=$failure;dictionaryInvokes=$fixture.invocations;
    dictionarySettlement=$control.settled} | ConvertTo-Json -Depth 8 -Compress
