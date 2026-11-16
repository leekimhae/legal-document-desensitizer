. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$Product=Get-StepProcess
$case=Find-StepCase
$binding=Read-StepJson (Join-Path $RunDir 'positive-case.json')
if(!$case -or $case.workspaceId -cne $binding.workspaceId){throw 'VERIFICATION_CASE_MISMATCH'}
$inputs=@(Get-StepMaterials)
$receiptDir=Join-Path $case.caseRoot '00_任务配置\imports'
$w=[Diagnostics.Stopwatch]::StartNew()
do{
    $receipts=@(if(Test-Path -LiteralPath $receiptDir){Get-ChildItem -LiteralPath $receiptDir -File -Filter '*.json' | Where-Object {$_.BaseName -match $Uuid}})
    $tree=Get-R17Tree -Limit 700
    $names=@($tree.elements|ForEach-Object {$_.name})
    $errors=@($names|Where-Object {$_ -match '[（(][A-Z][A-Z_]+[）)]|已阻止继续处理'})
    $shown=@($inputs|Where-Object {$names -ccontains $_.name})
    if($receipts.Count -gt 1 -or $errors.Count -or ($receipts.Count -eq 1 -and $shown.Count -eq 6)){break}
    Start-Sleep -Milliseconds 200
}while($w.Elapsed.TotalSeconds -lt 26)
$summary=[ordered]@{status='UNKNOWN';utc=$tree.utc;workspace=$case;product=$Product;uiMaterials=@($shown|ForEach-Object {$_.name});errors=$errors;receiptCount=$receipts.Count;receipt=$null;materials=@()}
if($receipts.Count -ne 1){
    if($receipts.Count -gt 1 -or $errors.Count){$summary.status='FAIL'}
    $summary
    return
}
$source=$receipts[0]
$r=Read-StepJson $source.FullName
$summary.receipt=[ordered]@{path=$source.FullName;sha256=Get-StepHash $source.FullName;workspaceId=$r.workspaceId;importBatchId=$r.batchId;importedAt=$r.importedAt;files=@($r.files).Count;rejected=$r.rejected}
$seen=@()
$receiptOk=($r.workspaceId -ceq $case.workspaceId -and $r.batchId -ceq $source.BaseName -and @($r.files).Count -eq 6 -and !$r.rejected.Count)
foreach($item in $inputs){
    $match=@($r.files|Where-Object name -ceq $item.name)
    $row=[ordered]@{name=$item.name;sourcePath=$item.source;sourceBytes=$item.bytes;sourceSha256=$item.sha256;materialId=$null;receiptBytes=$null;receiptSha256=$null;storedPath=$null;storedBytes=$null;storedSha256=$null;status='FAIL'}
    $summary.materials+=@($row)
    if($match.Count -ne 1){continue}
    $f=$match[0]
    $row.materialId=$f.materialId
    $row.receiptBytes=$f.bytes
    $row.receiptSha256=$f.sha256
    if(!$receiptOk -or $f.materialId -notmatch $Uuid -or $f.materialId -in $seen -or $f.extension -cne [IO.Path]::GetExtension($item.name)){continue}
    $seen+=$f.materialId
    $row.storedPath=Join-Path (Join-Path (Join-Path $case.caseRoot '01_原始材料') $r.batchId) ($f.materialId+$f.extension)
    if(!(Test-Path -LiteralPath $row.storedPath -PathType Leaf)){continue}
    $row.storedBytes=(Get-Item -LiteralPath $row.storedPath).Length
    $row.storedSha256=Get-StepHash $row.storedPath
    if($f.sourceSha256 -ceq $item.sha256 -and $f.sha256 -ceq $item.sha256 -and $row.storedSha256 -ceq $item.sha256 -and $row.storedBytes -eq $item.bytes -and $f.bytes -eq $item.bytes){$row.status='PASS'}
}
if(!$receiptOk -or $errors.Count -or @($summary.materials|Where-Object {$_.status -cne 'PASS'}).Count){$summary.status='FAIL'}
elseif($shown.Count -eq 6){$summary.status='PASS'}
if($summary.status -ceq 'PASS' -and !(Test-Path -LiteralPath (Join-Path $RunDir 'step01-materials.json'))){Save-StepEvidence 'step01-materials.json' $summary}
$summary
