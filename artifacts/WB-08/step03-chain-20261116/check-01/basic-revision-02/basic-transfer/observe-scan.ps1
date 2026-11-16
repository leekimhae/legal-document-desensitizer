. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))
$product=Get-StepProcess;$proof=Read-StepJson (Join-Path $RunDir 'step01-materials.json');$case=Find-StepCase
if(-not$case-or$proof.status-cne'PASS'-or$proof.materials.Count-ne1-or$case.workspaceId-cne$proof.workspace.workspaceId-or$product.mainPid-ne$proof.product.mainPid){throw 'SPECIAL_SCAN_OBSERVATION_SCOPE_DIFFERS'}
$tree=Get-R4Tree -Limit 3500;$names=@($tree.elements|ForEach-Object{$_.name})
$errors=@($names|Where-Object{$_-match'[（(][A-Z][A-Z0-9_]{2,}[）)]|识别回执已失效'})
$uiReceipt=[regex]::Match(($names-join''),'当前识别[：:]\s*(\d+)\s*份材料[，,]\s*(\d+)\s*处建议')
$root=Join-Path $case.caseRoot '04_审计与恢复\state-v2\scan'
$chain=@(if(Test-Path -LiteralPath (Join-Path $root 'successors')){Get-ChildItem -LiteralPath (Join-Path $root 'successors') -File -Filter 'next-*.json'|ForEach-Object{[pscustomobject]@{path=$_.FullName;sha256=Get-StepHash $_.FullName;value=(Read-StepJson $_.FullName)}}|Sort-Object{$_.value.sequence}})
$active=$null
if($chain.Count){
 for($i=1;$i-lt$chain.Count;$i++){if($chain[$i].value.sequence-ne($chain[$i-1].value.sequence+1)-or$chain[$i].value.predecessorDigest-cne$chain[$i-1].sha256){throw 'SPECIAL_SCAN_CHAIN_DIFFERS'}}
 $head=$chain[-1].value
 if($head.resourceKey-cne'scan'-or$head.object.generationId-cnotmatch$Uuid){throw 'SPECIAL_SCAN_ACTIVE_OBJECT_DIFFERS'}
 $p=Join-Path $root ('objects\'+$head.object.generationId+'\container.json');$bytes=[IO.File]::ReadAllBytes($p);$hash=Get-StepHash $p;$container=[Text.Encoding]::UTF8.GetString($bytes)|ConvertFrom-Json
 if($hash-cne$head.object.sha256-or$bytes.Length-ne$head.object.bytes-or$container.operationId-cne$head.operationId-or$container.action-cne$head.object.containerAction){throw 'SPECIAL_SCAN_CONTAINER_BINDING_DIFFERS'}
 $ids=@($container.payload.documents|ForEach-Object{$_.documentId})
 if($ids.Count-ne1-or$ids[0]-cne$proof.materials[0].materialId){throw 'SPECIAL_SCAN_DOCUMENT_BINDING_DIFFERS'}
 $active=[ordered]@{path=$p;sha256=$hash;bytes=$bytes.Length;operationId=$container.operationId;documentIds=$ids;generationId=$head.object.generationId}
}
$intent=Join-Path (Join-Path $RunDir 'step03-tools') 'step03-recognition.intent.json'
[ordered]@{status=$(if($errors.Count){'PRODUCT_ERROR'}elseif($active-and$uiReceipt.Success-and[int]$uiReceipt.Groups[1].Value-eq1){'SPECIAL_CURRENT_SCAN_OBSERVED'}else{'PENDING'});workspaceId=$case.workspaceId;materialId=$proof.materials[0].materialId;productPid=$product.mainPid;page02=($names-ccontains'批量解析案件材料');uiDocuments=$(if($uiReceipt.Success){[int]$uiReceipt.Groups[1].Value}else{$null});uiFindings=$(if($uiReceipt.Success){[int]$uiReceipt.Groups[2].Value}else{$null});activeScan=$active;recognitionIntentExists=(Test-Path -LiteralPath $intent);errors=$errors;fullR4=$false;canonicalSixDocumentCurrentScanProofIssued=$false;entered03=$false;resolveInvoked=$false}
