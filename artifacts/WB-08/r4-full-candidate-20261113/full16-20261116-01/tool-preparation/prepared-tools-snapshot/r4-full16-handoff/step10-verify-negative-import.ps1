. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'))))
$Product=Get-StepProcess
$case=Find-StepCase
$bound=Read-StepJson (Join-Path $RunDir 'negative-case.json')
if(!$case -or $case.workspaceId -cne $bound.workspaceId){throw 'R16_NEGATIVE_ACTIVE_CASE_BINDING'}
$material=Get-R16NegativeMaterial
$files=@(Get-ChildItem -LiteralPath (Join-Path $case.caseRoot '00_任务配置\imports') -File -Filter '*.json'|Where-Object {$_.BaseName -match $Uuid})
if($files.Count -ne 1){return @{status='PENDING_OR_DIFFERENT_IMPORT_COUNT';receipts=$files.Count}}
$receipt=Read-StepJson $files[0].FullName
if($receipt.workspaceId -cne $case.workspaceId -or @($receipt.files).Count -ne 1 -or $receipt.rejected.Count){throw 'R16_NEGATIVE_IMPORT_NOT_ONE_ACCEPTED_FILE'}
$f=$receipt.files[0]
$stored=Join-Path (Join-Path (Join-Path $case.caseRoot '01_原始材料') $receipt.batchId) ($f.materialId+$f.extension)
if($f.name -cne $material.name -or $f.sourceSha256 -cne $material.sourceSha256 -or $f.sha256 -cne $material.sourceSha256 -or (Get-StepHash $stored) -cne $material.sourceSha256 -or (Get-Item -LiteralPath $stored).Length -ne $material.bytes){throw 'R16_NEGATIVE_IMPORTED_BYTES_DIFFER'}
$report=@{status='PASS';workspace=$case;material=@{name=$f.name;materialId=$f.materialId;sourceSha256=$material.sourceSha256;bytes=$material.bytes;storedPath=$stored};receipt=@{path=$files[0].FullName;sha256=Get-StepHash $files[0].FullName};product=$Product}
if(!(Test-Path -LiteralPath (Join-Path $RunDir 'negative-materials.json'))){Save-StepEvidence 'negative-materials.json' $report}
$report
