. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'))))
$proof=Read-StepJson (Join-Path $RunDir 'negative-materials.json')
$root=Join-Path $proof.workspace.caseRoot '02_解析中间产物'
$routes=@(if(Test-Path -LiteralPath $root){foreach($dir in (Get-ChildItem -LiteralPath $root -Directory)){
 $path=Join-Path $dir.FullName 'route.json';if(![IO.File]::Exists($path)){continue}
 $r=Read-StepJson $path
 if($r.materialId -cne $proof.material.materialId){continue}
 [ordered]@{path=$path;sha256=Get-StepHash $path;sourceBound=($r.workspaceId -ceq $proof.workspace.workspaceId -and $r.sourceSha256 -ceq $proof.material.sourceSha256);route=$r}
}})
$tree=Get-R14Tree -Limit 1600
[ordered]@{utc=$tree.utc;workspaceId=$proof.workspace.workspaceId;materialId=$proof.material.materialId;routes=$routes;expectedSafeRejectionObserved=($routes.Count -eq 1 -and $routes[0].sourceBound -and $routes[0].route.status -ceq 'failed' -and $routes[0].route.errorCode -and !$routes[0].route.artifact);errors=@($tree.elements|Where-Object {$_.name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]|^解析失败$'});pending=($routes.Count -eq 0);rows=$tree.elements;businessAction=$false}
