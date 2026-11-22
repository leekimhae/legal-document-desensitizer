$parseProgress.phase='binding'
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))
$inputs=Read-StepJson (Join-Path $RunDir 'step01-materials.json')
$case=$inputs.workspace
$nav=Read-StepJson (Join-Path $RunDir 'step02-navigation.json')
$ids=@($inputs.materials | ForEach-Object {$_.materialId})
if($inputs.status -cne 'PASS' -or $case.workspaceId -cnotmatch $Uuid -or $nav.status -cne 'RETURNED_TO_02' -or
    $nav.workspaceId -cne $case.workspaceId -or $nav.activation.workspaceId -cne $case.workspaceId -or
    $nav.activation.intendedActivations -ne 1 -or ($nav.activation.materialIds -join ',') -cne ($ids -join ',') -or
    $inputs.product.mainPid -ne $life.anchor.mainPid -or $inputs.product.startedUtc -cne $life.anchor.startedUtc -or $ids.Count -ne 6){
    throw 'R18_PARSE_OBSERVATION_BINDING'
}
$parseProgress.phase='wait-02'
$tree=Wait-R18ParseRead {
    $view=Read-R18ParseView
    if((Assert-R18ParseView $view $case.workspaceId -AllowOffscreenBinding) -and
        $view.elements.name -ccontains '批量解析案件材料' -and $view.elements.name -cnotcontains '导入案件材料'){return $view}
}
$parseProgress.phase='receipt'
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
[ordered]@{utc=$tree.utc;workspaceId=$case.workspaceId;workspaceSeen=($names -ccontains ('工作区编号：'+$case.workspaceId));productPid=$life.anchor.mainPid;page02=($names -ccontains '批量解析案件材料');status=$status;errors=$errors;cancelControl=@($tree.elements|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '停止本批解析'}|Select-Object name,enabled,offscreen);fileCountWithRoute=$filesWithRoute.Count;routeCount=$routeFiles.Count;materials=$rows;navigation=$nav}
