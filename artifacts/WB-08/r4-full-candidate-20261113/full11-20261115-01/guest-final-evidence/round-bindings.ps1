# Definitions only. All IDs come from round-11 step01 or this case's active containers.
function Get-R11MaterialId([string]$Name){
 $rows=@((Get-R11Scope).materials|Where-Object {$_.name -ceq $Name})
 if($rows.Count -ne 1){throw ('R11_MATERIAL_NOT_UNIQUE '+$Name)}
 $rows[0].materialId
}
function Get-R11BoundRowOption([string]$Name,[string]$Category,[string]$Text){
 $id=Get-R11MaterialId $Name
 $display=if($id.Length -gt 24){$id.Substring(0,8)+'…'+$id.Substring($id.Length-8)}else{$id}
 $prefix='材料 '+$display+' · '+$Category+' · '+$Text+' · '
 $options=@(Get-R11Options '复核行' '逐项核对替换建议'|Where-Object {$_.StartsWith($prefix,[StringComparison]::Ordinal)})
 if($options.Count -ne 1){throw ('R11_ROW_OPTION_NOT_UNIQUE '+$Name+' '+$Text+' count='+$options.Count)}
 $options[0]
}
function Read-R11ActiveResource([ValidateSet('scan','resolve','policy')][string]$Resource){
 $scope=Get-R11Scope
 $root=Join-Path (Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $scope.workspaceId) ('04_审计与恢复\state-v2\'+$Resource)
 $records=@(Get-ChildItem -LiteralPath (Join-Path $root 'successors') -File -Filter 'next-*.json'|ForEach-Object {
  [pscustomobject]@{path=$_.FullName;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant();value=([IO.File]::ReadAllText($_.FullName)|ConvertFrom-Json)}
 }|Sort-Object {$_.value.sequence})
 if(!$records.Count){throw ('R11_NO_ACTIVE_RESOURCE '+$Resource)}
 for($i=1;$i -lt $records.Count;$i++){
  if($records[$i].value.sequence -ne ($records[$i-1].value.sequence+1) -or $records[$i].value.predecessorDigest -cne $records[$i-1].sha256){throw 'R11_ACTIVE_CHAIN_DIFFERS'}
 }
 $head=$records[-1].value
 if($head.resourceKey -cne $Resource -or $head.object.generationId -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'R11_ACTIVE_OBJECT_ID_DIFFERS'}
 $path=Join-Path $root ('objects\'+$head.object.generationId+'\container.json')
 $bytes=[IO.File]::ReadAllBytes($path)
 $digest=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
 $container=[Text.Encoding]::UTF8.GetString($bytes)|ConvertFrom-Json
 if($digest -cne $head.object.sha256 -or $bytes.Length -ne $head.object.bytes -or $container.operationId -cne $head.operationId -or $container.action -cne $head.object.containerAction){throw 'R11_ACTIVE_CONTAINER_BINDING_DIFFERS'}
 [pscustomobject]@{path=$path;sha256=$digest;container=$container;activation=$head}
}
function Get-R11ContextRole($Finding){
 if($Finding.text -cne '王同名'){return 'other'}
 # Read the local context immediately touching each occurrence. A document can
 # contain both people: the reference after 与采购方 belongs to the buyer.
 if($Finding.contextBefore -match '采购方$'){return 'buyer-reference'}
 if($Finding.contextAfter -match '^[（(]采购方代表'){return 'buyer'}
 if($Finding.contextAfter -match '^[（(]供货方代表'){return 'supplier'}
 throw ('R11_SAME_NAME_ROLE_UNRESOLVED '+$Finding.mentionId)
}
function Get-R11NameSplitPlan {
 $scope=Get-R11Scope
 $active=Read-R11ActiveResource resolve
 $rows=@(foreach($doc in $active.container.payload.documents){
  if($scope.materials.materialId -cnotcontains $doc.documentId){throw 'R11_RESOLVE_DOCUMENT_OUTSIDE_IMPORT'}
  foreach($f in $doc.findings){if($f.categoryId -ceq 'name'){
   $role=Get-R11ContextRole $f
   [pscustomobject]@{documentId=$doc.documentId;mentionId=$f.mentionId;text=$f.text;contextBefore=$f.contextBefore;contextAfter=$f.contextAfter;role=$role;entityId=$f.entityId;suggestedToken=$f.suggestedToken}
  }}
 })
 [ordered]@{workspaceId=$scope.workspaceId;resolveSha256=$active.sha256;rows=$rows;observedNameCount=$rows.Count;expectedFindingCountInformationalOnly=14}
}
