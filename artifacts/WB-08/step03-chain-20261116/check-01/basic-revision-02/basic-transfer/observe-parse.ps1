. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$Product=Get-StepProcess
$inputs=Read-StepJson (Join-Path $RunDir 'step01-materials.json')
$case=$inputs.workspace
$tree=Get-R4Tree -Limit 1300
$names=@($tree.elements|ForEach-Object {$_.name})
$status=@($tree.elements|Where-Object {$_.type -eq 'Text' -and $_.name -match '^本批|^正在批量解析|^正在停止并回收'}|ForEach-Object {$_.name})
$errors=@($names|Where-Object {$_ -match '[（(][A-Z][A-Z_]+[）)]|^本批已停止|^本批异常停止|^解析失败$|^已取消$'}|Select-Object -Unique)
$root=Join-Path $case.caseRoot '02_解析中间产物'
$routeFiles=@(foreach($dir in (Get-ChildItem -LiteralPath $root -Directory)){
    $p=Join-Path $dir.FullName 'route.json'
    if([IO.File]::Exists($p)){$p}
})
$rows=@(foreach($item in $inputs.materials){
    $ui=@($tree.elements|Where-Object {$_.type -ceq 'ListItem' -and $_.name.StartsWith($item.name)}|ForEach-Object {$_.name})
    $routes=@(foreach($path in $routeFiles){
        $r=Read-StepJson $path
        if($r.materialId -cne $item.materialId){continue}
        $result=[ordered]@{routePath=$path;routeSha256=Get-StepHash $path;routeJobId=$r.routeJobId;sourceMatches=($r.workspaceId -ceq $case.workspaceId -and $r.sourceSha256 -ceq $item.sourceSha256);status=$r.status;errorCode=$r.errorCode;failureStage=$r.failureStage;finalEngine=$r.finalEngine;completedAt=$r.completedAt;durationMs=$r.durationMs;attempts=$r.attempts;artifact=$r.artifact;resultPath=$null;resultSha256=$null;resultBytes=$null;resultVerified=$false}
        if($r.artifact.jobId -match $Uuid -and $r.artifact.output -in 'document.md','ocr.json'){
            $p=Join-Path (Join-Path $root $r.artifact.jobId) $r.artifact.output
            $result.resultPath=$p
            if([IO.File]::Exists($p)){
                $result.resultSha256=Get-StepHash $p
                $result.resultBytes=(Get-Item -LiteralPath $p).Length
                $result.resultVerified=($result.resultSha256 -ceq $r.artifact.sha256 -and $result.resultBytes -eq $r.artifact.bytes)
            }
        }
        $result
    })
    [ordered]@{name=$item.name;materialId=$item.materialId;ui=$ui;routes=$routes}
})
$filesWithRoute=@($rows|Where-Object {$_.routes.Count -gt 0})
$nav=Join-Path $RunDir 'step02-navigation.json'
$summary=[ordered]@{utc=$tree.utc;workspaceId=$case.workspaceId;workspaceSeen=($names -ccontains ('工作区编号：'+$case.workspaceId));productPid=$Product.mainPid;page02=($names -ccontains '批量解析案件材料');status=$status;errors=$errors;cancelControl=@($tree.elements|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '停止本批解析'}|Select-Object name,enabled,offscreen);fileCountWithRoute=$filesWithRoute.Count;routeCount=$routeFiles.Count;materials=$rows;navigation=$(if([IO.File]::Exists($nav)){Read-StepJson $nav})}

if($inputs.materials.Count-ne1-or$summary.workspaceId-cne$inputs.workspace.workspaceId-or$Product.mainPid-ne$inputs.product.mainPid){throw 'SPECIAL_PARSE_SCOPE_DIFFERS'}
$observed=@($summary.materials[0].routes)
$summary.specialStatus='PENDING'
if($observed.Count-gt1){throw 'SPECIAL_DUPLICATE_ROUTE'}
if($observed.Count-eq1){
 $r=$observed[0]
 if($r.finalEngine-ceq'mineru'-or@($r.attempts|Where-Object engine -CEQ 'mineru').Count-ne0){throw 'SPECIAL_OCR_FORBIDDEN'}
 if($r.status-in@('failed','cancelled')){throw 'SPECIAL_TXT_PARSING_FAILED'}
 if($r.status-ceq'succeeded'){
  if(-not$r.sourceMatches-or-not$r.resultVerified-or$r.finalEngine-cne'markitdown'-or$r.artifact.output-cne'document.md'-or$r.attempts.Count-ne1-or$r.attempts[0].engine-cne'markitdown'-or$r.attempts[0].status-cne'succeeded'-or-not$summary.page02){throw 'SPECIAL_TXT_PARSE_PROOF_INVALID'}
  $proof=[ordered]@{status='PASS';kind='BUTTON_VISIBILITY_SINGLE_TXT_PARSE_ONLY';utc=[DateTime]::UtcNow.ToString('o');workspaceId=$inputs.workspace.workspaceId;materialId=$inputs.materials[0].materialId;sourceSha256=$inputs.materials[0].sourceSha256;routePath=$r.routePath;routeSha256=$r.routeSha256;routeJobId=$r.routeJobId;documentPath=$r.resultPath;documentSha256=$r.resultSha256;documentBytes=$r.resultBytes;finalEngine=$r.finalEngine;noOCR=$true;page02=$true;recognitionSubmitted=$false;fullR4=$false}
  if(-not(Test-Path -LiteralPath (Join-Path $RunDir 'parse-proof.json'))){Save-StepEvidence 'parse-proof.json' $proof}
  $summary.specialStatus='TXT_PARSE_PASS_NO_OCR'
 }
}
$summary
