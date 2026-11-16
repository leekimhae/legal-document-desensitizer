# Reports include only original allowlisted metadata; no bodies or passwords.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Assert-R17NoSecretPrompt
$scope=Get-R17LaterScope
$root=Join-Path $RunDir 'external-tools\工具\授权负例\reports'
$rows=@(if(Test-Path -LiteralPath $root){foreach($file in (Get-ChildItem -LiteralPath $root -File -Filter 'probe-*.json')){
 $bytes=[IO.File]::ReadAllBytes($file.FullName)
 $value=[Text.Encoding]::UTF8.GetString($bytes)|ConvertFrom-Json
 $different=@($value.events|Where-Object {$_.workspaceId -and $_.workspaceId -cne $scope.workspaceId})
 [ordered]@{path=$file.FullName;bytes=$bytes.Length;sha256=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant();base64=[Convert]::ToBase64String($bytes);allWorkspaceEventsBound=($different.Count -eq 0);noBodiesOrPasswords=$value.noBodiesOrPasswords;tests=$value.tests;eventCount=@($value.events).Count;scope=$value.scope}
}})
[ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;reports=$rows;allEventsBound=(@($rows|Where-Object {!$_.allWorkspaceEventsBound}).Count -eq 0);testsExpected=@('A1','A2','A3');probeExecutedByThisRead=$false}
