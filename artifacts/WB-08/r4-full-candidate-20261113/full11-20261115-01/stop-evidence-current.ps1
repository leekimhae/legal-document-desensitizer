. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'directory-identity.ps1'))))
$scope=Get-R11Scope
$view=Get-R11View
$priorPath=Join-Path $RunDir 'frozen-directories-before.json'
$before=if([IO.File]::Exists($priorPath)){([IO.File]::ReadAllText($priorPath)|ConvertFrom-Json).directories}else{@()}
$checks=@(foreach($entry in $before){
 try{
  $present=Test-Path -LiteralPath $entry.path -PathType Container
  $nowId=if($present){[R11DirectoryId]::Read($entry.path)}else{$null}
  [ordered]@{path=$entry.path;originalId=$entry.id;currentId=$nowId;present=$present;identityPreserved=($present -and $nowId -ceq $entry.id)}
 }catch{[ordered]@{path=$entry.path;originalId=$entry.id;identityPreserved=$false;error=$_.Exception.Message}}
})
$report=[ordered]@{utc=[datetime]::UtcNow.ToString('o');run='full11-20261115-01';workspaceId=$scope.workspaceId;subsequentBusinessDispatchForbidden=$true;status='STOP_EVIDENCE_CAPTURE_ONLY';publishRoot=$scope.publishRoot;currentView=$view;frozenDirectoryChecks=$checks;frozenDirectoriesPreserved=($before.Count -gt 0 -and @($checks|Where-Object {!$_.identityPreserved}).Count -eq 0);dumps=@(if(Test-Path -LiteralPath (Join-Path $RunDir 'dumps')){Get-ChildItem -LiteralPath (Join-Path $RunDir 'dumps') -File|Select-Object Name,Length,LastWriteTimeUtc});limits=@('Evidence capture only: caller must stop subsequent business dispatch; no further business dispatch or twelfth run is authorized.')}
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($report|ConvertTo-Json -Depth 30))
$stream=[IO.File]::Open((Join-Path $RunDir ('stop-evidence-'+[datetime]::UtcNow.ToString('yyyyMMddTHHmmssfffffffZ')+'.json')),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
$report
